// What pages say about named places (hotels, restaurants): shared by the stays and the food specialist.
//
// A list of ten hotels is one page, so the danger is not an invented price but a real one that belongs to the hotel
// above. env.pull already checks that the words are on the page; this file checks WHOSE words they are: a fact counts
// for a place only when that place is the last one named before it, and no other numbered entry starts in between.

import type { TripLink, TripPlace, TripPoint, TripRating } from '../../../../shared/trip/types.js';
import { OSM_CREDIT, osmUrl, type OsmPlace } from '../../lib/travel/overpass.js';
import { waitFor } from '../../lib/travel/post.js';
import type { SourceBook, SourceInput } from './book.js';
import type { TripEnv } from './contract.js';
import type { PullDoc, PullSpec } from './pull.js';
import { currencyOf, DOLLAR_CODES, moneyFrom, plain, ratingFrom, reviewCountFrom, type Money } from './read.js';

// ---------------------------------------------------------------- names ------

/** Words that name a kind of place, not a place. */
const GENERIC = new Set(
  ('the a an at of in on and y e de del della di da do dos das la las le les el los il lo by to for with ' +
    'hotel hotels hostel hostels hostal hostales guesthouse guest house inn motel resort resorts suite suites lodge apartments apartment aparthotel bnb b spa ' +
    'boutique restaurant restaurants restaurante ristorante trattoria osteria cafe caffe coffee bar grill bistro bistrot kitchen eatery diner food').split(' ')
);

/** The words that tell a place apart: without its kind and its town. All of its words when nothing else is left. */
export const tellingWords = (name: string, town = ''): string[] => {
  const all = plain(name).split(' ').filter(Boolean);
  const place = new Set(plain(town).split(' '));
  const left = all.filter((w) => !GENERIC.has(w) && !place.has(w));
  return left.length ? left : all;
};

const HOSTEL = /\b(?:hostels?|hostales?|backpackers?)\b/i;
const HOTEL = /\bhotels?\b/i;

/** 3: the same words. 2: one name is the other with something added. 0: not the same. */
export const sameName = (a: string, b: string, town = ''): 0 | 2 | 3 => {
  // "Central Hostel" and "Hotel Central" share every telling word and are two places.
  if ((HOSTEL.test(a) && HOTEL.test(b)) || (HOTEL.test(a) && HOSTEL.test(b))) return 0;
  const [x, y] = [tellingWords(a, town), tellingWords(b, town)];
  if (!x.length || !y.length) return 0;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (!short.every((w) => long.includes(w))) return 0;
  if (short.length === long.length) return 3;
  // One short word ("Central") is in too many names to stand for one of them.
  const enough = short.length > 1 || (short[0].length >= 6 && long.length <= 3);
  return enough ? 2 : 0;
};

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h));
};
export const kmBetween = km;

const namedOnMap = (name: string, places: OsmPlace[], stop: TripPlace): { top: OsmPlace[]; exact: boolean } => {
  const scored = places.map((p) => ({ p, s: Math.max(...p.names.map((n) => sameName(name, n, stop.name)), sameName(name, p.name, stop.name)) })).filter((x) => x.s > 0);
  const best = Math.max(0, ...scored.map((x) => x.s));
  return { top: scored.filter((x) => x.s === best).map((x) => x.p).sort((a, b) => km(stop, a) - km(stop, b)), exact: best === 3 };
};

/** The place on the map with this name. `several` when the best matches stand apart and nothing says which is meant. */
export const onMap = (name: string, places: OsmPlace[], stop: TripPlace): OsmPlace | 'several' | null => {
  const { top } = namedOnMap(name, places, stop);
  if (!top.length) return null;
  if (top.some((p) => km(top[0], p) > 0.3)) return 'several';
  // The same building is often drawn twice: take the entry that says more.
  return [...top].sort((a, b) => Object.keys(b.tags).length - Object.keys(a.tags).length)[0];
};

/** Restaurants of exactly this name that stand apart, nearest first: its branches. What one of them states is not true of the next. */
export const branchesOf = (name: string, places: OsmPlace[], stop: TripPlace): OsmPlace[] => {
  const { top, exact } = namedOnMap(name, places, stop);
  return exact && top.some((p) => km(top[0], p) > 0.3) ? top : [];
};
/** The one branch that stands in the area a page names ("Barranco"), when exactly one does. */
export const branchIn = (branches: OsmPlace[], area: string | undefined): OsmPlace | null => {
  const at = plain(area ?? '');
  const hits = at.length < 3 ? [] : branches.filter((p) => Object.entries(p.tags).some(([k, v]) => /^addr:(?:suburb|neighbourhood|quarter|district|city_district|street|place)$/.test(k) && plain(v).length > 2 && (` ${plain(v)} `.includes(` ${at} `) || ` ${at} `.includes(` ${plain(v)} `))));
  return hits.length === 1 ? hits[0] : null;
};

// ----------------------------------------------------------- who is meant ------

interface Line {
  raw: string;
  /** Normalised, as read.ts looks words up. */
  words: string;
  at: number;
  owner: string | null;
}

/** The names in some normalised words, the last one first; inside a longer name a shorter one does not count. */
const namesIn = (words: string, names: string[]): { name: string; from: number; to: number }[] => {
  const hits = names
    .map((name) => ({ name, w: plain(name) }))
    .filter((x) => x.w)
    .map((x) => ({ name: x.name, from: ` ${words} `.lastIndexOf(` ${x.w} `), len: x.w.length }))
    .filter((x) => x.from >= 0)
    .map((x) => ({ name: x.name, from: x.from, to: x.from + x.len }));
  return hits.filter((h) => !hits.some((o) => o !== h && o.from <= h.from && o.to >= h.to && o.to - o.from > h.to - h.from)).sort((a, b) => b.to - a.to);
};

/** How far a mention carries: past this many characters of text a sentence is no longer about it. */
const REACH = 1_600;

/** Lines inside an entry that look like a heading and name nobody. */
const SUBHEAD = /^\W*(?:why|what|where|when|how|who|the (?:rooms?|food|location|verdict|vibe|setting|good|bad|service)|best for|good for|great for|ideal for|rooms?|rates?|prices?|address|location|pros|cons|highlights|amenities|facilities|book|check|view|see|read|free|swimming|air|show|get|more|map|photos?|image|credit|contact|phone|website|open|opening|our|editor|insider|top tip|good to know)\b/i;
/** A short line in capitals on its own: "Casa de la Abuela". */
const isTitle = (raw: string): boolean => {
  const words = raw.replace(/^[#*\s]+|[*\s]+$/g, '').split(/\s+/);
  if (words.length < 2 || words.length > 8 || raw.trim().length > 70 || /[.!?:;,]|\d{3}/.test(raw) || SUBHEAD.test(raw)) return false;
  return words.filter((w) => /^\p{Lu}/u.test(w)).length >= 2 && !words.some((w) => w.length > 3 && /^\p{Ll}/u.test(w));
};
/** A line that opens an entry of its own: "4. Another place", or a short line that names a hotel or restaurant. */
const opensEntry = (raw: string): boolean =>
  /^\s*(?:#{1,4}\s*)?\d{1,2}\s*[.):-]\s*\p{Lu}/u.test(raw) ||
  // The full stop after the number has already cut the name off it.
  /^\s*(?:#{1,4}\s*)?\d{1,2}\s*[.):]\s*$/.test(raw) ||
  (raw.trim().length <= 70 && /^\s*(?:#{1,4}\s*|\*\*)?\p{Lu}/u.test(raw) && !/[.!?:,;]\s*$/.test(raw) && /\b(?:hotel|hostel|hostal|inn|guest ?house|resort|lodge|suites|restaurante?|ristorante|trattoria|caf[eé]|bistro|kitchen)\b/i.test(raw) && !SUBHEAD.test(raw));
/** "The 12 best hotels in Cusco": a list, whatever else its title names. */
const LIST_TITLE = /\b(?:best|top|\d+)\b.*\b(?:hotels?|hostels?|places|restaurants?|stays?|eats?|caf[eé]s?)\b/i;

/** One page cut into sentences, each with the place it is about. */
export class PageLines {
  private readonly lines: Line[] = [];
  private readonly flat: string;

  constructor(doc: Pick<PullDoc, 'text'> & { title?: string }, names: string[]) {
    const known = [...new Set(names)];
    // A page about one hotel names it in the title and then says "we" and "it".
    const inTitle = LIST_TITLE.test(doc.title ?? '') ? [] : namesIn(plain(doc.title ?? ''), known);
    let owner: string | null = inTitle.length === 1 ? inTitle[0].name : null;
    let whole = owner !== null;
    let at = 0;
    let since = 0;
    let justNamed = false;
    const flat: string[] = [];
    for (const raw of doc.text.split(/(?<=[.!?])\s+|\n+/)) {
      const words = plain(raw);
      if (!words) continue;
      const said = namesIn(words, known)[0];
      if (said) {
        whole = whole && said.name === owner;
        owner = said.name;
        since = at;
      } else if (opensEntry(raw) || (isTitle(raw) && !justNamed) || (!whole && at - since > REACH)) {
        // Somebody nobody asked about still ends the entry before it.
        owner = null;
        whole = false;
      }
      this.lines.push({ raw: raw.trim(), words, at, owner });
      // Right under a name stands its street or its part of town, in capitals too.
      justNamed = !!said;
      flat.push(words);
      at += words.length + 1;
    }
    this.flat = flat.join(' ');
  }

  /** Which place a quote is about, or null when the page does not make it clear. */
  ownerOf(quote: string): string | null {
    const i = ` ${this.flat} `.indexOf(` ${plain(quote)} `);
    if (i < 0) return null;
    let found: Line | null = null;
    for (const l of this.lines) {
      if (l.at > i) break;
      found = l;
    }
    return found?.owner ?? null;
  }

  /** The page's own sentences about a place. */
  about(name: string): string[] {
    return this.lines.filter((l) => l.owner === name).map((l) => l.raw);
  }
}

/**
 * The place some words in a quote are about, going by the quote alone: the only one it names, or the last one before
 * the words. Undefined when it names nobody, null when it names several and the order does not settle it.
 */
export const whoseInQuote = (quote: string, words: string, names: string[], same: (a: string) => string): string | null | undefined => {
  const q = plain(quote);
  const hits = namesIn(q, names);
  if (!hits.length) return undefined;
  if (new Set(hits.map((h) => same(h.name))).size === 1) return hits[0].name;
  const at = ` ${q} `.indexOf(` ${plain(words)} `);
  return hits.find((h) => h.to <= at)?.name ?? null;
};

// ---------------------------------------------------------------- facts ------

export type Said =
  | { kind: 'price'; money: Money; per: 'night' | 'meal'; covers?: string }
  | { kind: 'rating'; value: number; outOf: number; count?: number; platform: string }
  | { kind: 'area'; text: string }
  | { kind: 'liked' | 'complaint' | 'dish'; text: string };

export type Fact = Said & { place: string; src: string[]; doc: PullDoc };

/** One place as the pages tell it. */
export interface Named {
  name: string;
  facts: Fact[];
  /** Its own sentences, with the page they are on. */
  lines: { text: string; doc: PullDoc }[];
  docs: PullDoc[];
}

/** Names a list page uses for itself or for a shop, never for a place to stay or eat. */
const NOT_A_PLACE = /^(?:the\s+)?(?:best|top|cheap|cheapest|budget|luxury|our|these|this|hotels?|hostels?|restaurants?|caf[eé]s?|rooms?|breakfast|dinner|lunch|center|centre|downtown|old town|historic cent(?:er|re))\b|booking\.com|tripadvisor|airbnb|expedia|agoda|hotels\.com|hostelworld|google/i;

const REVIEW_SITES: [RegExp, string][] = [
  [/(^|\.)tripadvisor\./, 'Tripadvisor'], [/(^|\.)booking\.com$/, 'Booking.com'], [/(^|\.)hotels\.com$/, 'Hotels.com'], [/(^|\.)expedia\./, 'Expedia'],
  [/(^|\.)agoda\.com$/, 'Agoda'], [/(^|\.)hostelworld\.com$/, 'Hostelworld'], [/(^|\.)kayak\./, 'Kayak'], [/(^|\.)trip\.com$/, 'Trip.com'], [/(^|\.)happycow\.net$/, 'HappyCow']
];
const PLATFORM = /\b(trip ?advisor|booking\.com|google|hotels\.com|expedia|agoda|hostelworld|kayak|happy ?cow|yelp|foursquare|michelin)\b/i;
export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
};
const platformOf = (quote: string, doc: PullDoc): string => {
  const said = PLATFORM.exec(quote)?.[1];
  if (said) return REVIEW_SITES.find(([, n]) => plain(n).replace(/ /g, '') === plain(said).replace(/ /g, ''))?.[1] ?? said[0].toUpperCase() + said.slice(1).toLowerCase();
  const site = siteOf(doc.url);
  return REVIEW_SITES.find(([re]) => re.test(site))?.[1] ?? site;
};

const NIGHTLY = /\bnight(?:s|ly)?\b|\broom rates?\b|\brates? (?:start|from|begin)|\b(?:rooms?|doubles?|dorms?|beds?|suites?) (?:start |begin )?(?:from|at)\b|\bnoche\b|\bnacht\b|\bnuit\b|\bnotte\b/i;
const MEALY = /\b(?:mains?|main courses?|meals?|menus?|dish(?:es)?|plates?|lunch|dinner|breakfast|brunch|bowls?|per person|set|tasting)\b/i;
/** Money that is not the price of the room or the meal. */
const OTHER_MONEY = /\b(?:save|saving|off|discount|deposit|fees?|parking|taxi|transfer|cashback|voucher|credit)\b/i;

/** "4-star hotel" is a class, not what guests think of it. */
const isClass = (words: string, quote: string): boolean => /\d(?:[.,]\d)?\s*[- ]?stars?\b/i.test(words) && !/\/|out of|\bof (?:5|10)\b/i.test(words) && !/\b(?:rated|rating|reviews?|score[sd]?|guests? (?:gave|give))\b/i.test(quote);

const upper = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A copied phrase as a line on a card: no loose punctuation, a capital, at most 140 characters. */
export const tidy = (words: string): string => {
  const s = words.replace(/\s+/g, ' ').replace(/^[\s,;:.–—-]+|[\s,;:–—-]+$/g, '').trim();
  return upper(s.length <= 140 ? s : `${s.slice(0, 139).replace(/\s+\S*$/, '')}…`);
};

const DOLLARS = new Set(DOLLAR_CODES.filter((c) => c !== 'USD'));
const NAMES_DOLLAR = new RegExp(`US\\s?\\$|\\b(?:${DOLLAR_CODES.join('|')})\\b|\\bdollars?\\b`, 'i');
/** A night or a meal never costs this little in these, so a small "$" figure is US dollars. */
const BIG_FIGURES = new Set(['CLP', 'COP', 'ARS']);

/**
 * Money on a page about a country that also writes "$". "$250" on a .com page about Sydney may be either dollar: only
 * the country's own site settles it. A figure whose currency is a guess is not a price.
 */
export const pageMoney = (words: string, quote: string, url: string, stop: Pick<TripPlace, 'currency' | 'countryCode'>): Money | null => {
  const own = stop.currency;
  const said = moneyFrom(words, own) ? words : `${words} ${currencyOf(quote, own) ?? ''}`;
  const bare = /(?:^|[^A-Za-z])\$/.test(quote) && !NAMES_DOLLAR.test(quote);
  if (own && DOLLARS.has(own) && bare) {
    const home = stop.countryCode && siteOf(url).endsWith(`.${stop.countryCode.toLowerCase()}`);
    if (home) return moneyFrom(said, own);
    const us = moneyFrom(words);
    return us && BIG_FIGURES.has(own) && (us.high ?? us.low) < 2_000 ? us : null;
  }
  return moneyFrom(said, own);
};

/** Read one copied item. Null when its words do not hold what they are said to hold. */
export const readSaid = (kind: string, words: string, quote: string, doc: PullDoc, thing: 'hotel' | 'restaurant', stop: Pick<TripPlace, 'currency' | 'countryCode'>): Said | null => {
  if (kind === 'price') {
    if (OTHER_MONEY.test(words) || !(thing === 'hotel' ? NIGHTLY : MEALY).test(quote)) return null;
    const money = pageMoney(words, quote, doc.url, stop);
    if (!money) return null;
    if (thing === 'restaurant') return { kind: 'price', money, per: 'meal', covers: mealOf(quote) };
    const room = /\b(dorms?|doubles?|twins?|singles?|suites?|triples?)\b/i.exec(quote)?.[1].toLowerCase().replace(/s$/, '');
    return { kind: 'price', money, per: 'night', covers: `${room ? (room === 'dorm' ? 'a bed in a dorm' : `a ${room} room`.replace('suite room', 'suite')) : 'one room'}, taxes not stated` };
  }
  if (kind === 'rating') {
    const r = ratingFrom(words) ?? ratingFrom(quote);
    // The scale may stand outside the copied words ("8.7 ... out of 10"), the score itself may not.
    const shown = Number(/\d+(?:[.,]\d+)?/.exec(words)?.[0].replace(',', '.'));
    if (!r || shown !== r.value || isClass(words, quote)) return null;
    return { kind: 'rating', ...r, count: reviewCountFrom(quote) ?? undefined, platform: platformOf(quote, doc) };
  }
  const text = tidy(words);
  if (kind === 'area') return text.length >= 3 && text.length <= 60 && !/\d{3,}/.test(text) ? { kind: 'area', text } : null;
  if (kind === 'liked' || kind === 'complaint' || kind === 'dish') return text.length >= (kind === 'dish' ? 3 : 8) && !turnedRound(quote, words) ? { kind, text } : null;
  return null;
};

/** "The staff is not friendly", "skip the soup": the copied words are there and mean the opposite. */
const TURNED = /\b(?:not|no|never|without|hardly|isn'?t|wasn'?t|aren'?t|weren'?t|don'?t|didn'?t|avoid|skip|lacks?|lacking|free of)\b[^.;,]{0,24}$/i;
const turnedRound = (quote: string, words: string): boolean => {
  const i = quote.toLowerCase().indexOf(words.toLowerCase());
  return i > 0 && TURNED.test(quote.slice(0, i));
};

/** What the money buys at a restaurant, in the page's words. */
const mealOf = (quote: string): string | undefined => {
  if (/\btasting\b/i.test(quote)) return 'a tasting menu';
  if (/\bset (?:menu|lunch|dinner)\b/i.test(quote)) return 'a set menu';
  if (/\bmains?\b|\bmain courses?\b/i.test(quote)) return 'a main course';
  return undefined;
};

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

type Look = 'figures' | 'opinions' | 'both';

/** How much is read for each town. Readings take turns with every other specialist's, so many towns get one each. */
export const readingPlan = (stops: number): { pages: number; perCall: number; looks: Look[] } =>
  stops <= 1 ? { pages: 4, perCall: 2, looks: ['figures', 'opinions'] } : stops === 2 ? { pages: 3, perCall: 3, looks: ['figures', 'opinions'] } : { pages: 2, perCall: 2, looks: ['both'] };

/**
 * Read pages for the places they name: figures in one pass and opinions in another, side by side, or both at once.
 * Pages go in small groups, so a long list is read further down than its first three entries. `others` are places
 * known to be in town: a sentence after one of their names is about them, even when nobody copied anything about them.
 */
export const readPlaces = async (
  env: Pick<TripEnv, 'pull'>, docs: PullDoc[], stop: TripPlace, thing: 'hotel' | 'restaurant', opts: { perCall?: number; looks?: Look[]; others?: string[] } = {}
): Promise<Named[]> => {
  const hotel = thing === 'hotel';
  const what = hotel ? 'hotels, hostels and guesthouses' : 'restaurants and cafes';
  const spec = (look: Look): PullSpec<{ place: string; said: Said; words: string; quote: string; url: string }> => {
    const figures = look !== 'opinions';
    const opinions = look !== 'figures';
    const kinds = [...(figures ? ['price', 'rating', 'area'] : []), ...(opinions ? ['liked', 'complaint', ...(hotel ? [] : ['dish'])] : [])];
    const meanings = [
      figures && `price (what ${hotel ? 'a night' : 'a meal or a main'} costs)`,
      figures && `rating (a guest score with its scale, such as ${hotel ? '8.7/10; never the star class' : '4.6/5'})`,
      figures && 'area (the part of town it is in)',
      opinions && 'liked (one thing guests or editors like)',
      opinions && 'complaint (one thing they complain about)',
      opinions && !hotel && 'dish (a dish the page tells you to order)'
    ].filter(Boolean);
    return {
      what: `The ${what} in ${stop.name} these pages name, with ${[figures && 'the figures they give', opinions && 'what guests or editors say, good and bad'].filter(Boolean).join(' and ')} for each.`,
      example: figures ? (hotel ? { place: 'Casa Example', kind: 'price', words: 'from US$95 a night' } : { place: 'Example Kitchen', kind: 'price', words: 'mains from US$9' }) : hotel ? { place: 'Casa Example', kind: 'complaint', words: 'thin walls and street noise at night' } : { place: 'Example Kitchen', kind: 'dish', words: 'quinoa and mushroom risotto' },
      rules: [
        `"place" is the ${thing}'s own name exactly as the page writes it. Leave out chains in general, booking sites and anything outside ${stop.name}.`,
        'The quote must be about that place and no other.',
        'One item for each thing said: the same place can come back several times.',
        `"kind" is one of: ${meanings.join(', ')}.`,
        ...(figures ? ['For a figure or an area, "words" is only that with what belongs to it: "from US$95 a night", "8.7/10", "San Blas".'] : []),
        ...(opinions ? ['For an opinion, "words" is 2 to 14 words copied from the quote that say it by themselves. Not an address, a price or a list of facilities.'] : [])
      ],
      copied: ['words'],
      named: ['place'],
      max: 14,
      keep: (item, doc) => {
        if (!kinds.includes(item.kind) || !item.place || item.place.length > 80 || NOT_A_PLACE.test(item.place) || !item.words || plain(item.place) === plain(stop.name)) return null;
        const said = readSaid(item.kind, item.words, item.quote ?? '', doc, thing, stop);
        return said ? { place: item.place, said, words: item.words, quote: item.quote, url: doc.url } : null;
      }
    };
  };
  const calls = chunks(docs, opts.perCall ?? 2).flatMap((some) => (opts.looks ?? ['figures', 'opinions']).map((look) => env.pull(spec(look), some)));
  const pulled = (await Promise.all(calls.map((c) => c.catch(() => [])))).flat();
  if (!pulled.length) return [];

  // One place, however each page writes it. The longest spelling names it: "Tierra Viva" is less than its full name.
  const spelled = [...new Set(pulled.map((p) => p.place))].sort((a, b) => b.length - a.length);
  const main = new Map<string, string>();
  for (const s of spelled) {
    const like = [...new Set(main.values())].filter((m) => sameName(s, m, stop.name) > 0);
    // A short name that fits two places belongs to neither.
    main.set(s, like.length === 1 ? like[0] : like.find((m) => sameName(s, m, stop.name) === 3) ?? s);
  }
  // A one-word name off the map ("Green") is too often just a word.
  const others = (opts.others ?? []).filter((o) => tellingWords(o, stop.name).length > 1 && !spelled.some((s) => sameName(s, o, stop.name)));
  const pages = new Map(docs.map((d) => [d.url, { doc: d, lines: new PageLines(d, [...spelled, ...others]) }]));
  const out = new Map<string, Named>();
  for (const p of pulled) {
    const page = pages.get(p.url);
    if (!page) continue;
    const name = main.get(p.place)!;
    const here = whoseInQuote(p.quote, p.words, spelled, (n) => main.get(n)!);
    const about = here === undefined ? page.lines.ownerOf(p.quote) : here;
    if (!about || main.get(about) !== name) continue;
    const one = out.get(name) ?? { name, facts: [], lines: [], docs: [] };
    one.facts.push({ ...p.said, place: name, src: p.src, doc: page.doc });
    if (!one.docs.includes(page.doc)) one.docs.push(page.doc);
    out.set(name, one);
  }
  for (const one of out.values()) {
    const ways = spelled.filter((s) => main.get(s) === one.name);
    for (const { doc, lines } of pages.values()) for (const w of ways) for (const text of lines.about(w)) one.lines.push({ text, doc });
  }
  return [...out.values()];
};

/** Two readings of the same town as one: the same place is one place, with the facts of both. */
export const joinNamed = (a: Named[], b: Named[], town: string): Named[] => {
  const out = a.map((n) => ({ ...n, facts: [...n.facts], lines: [...n.lines], docs: [...n.docs] }));
  for (const n of b) {
    const like = out.filter((o) => sameName(o.name, n.name, town));
    const one = like.find((o) => sameName(o.name, n.name, town) === 3) ?? (like.length === 1 ? like[0] : undefined);
    if (!one) {
      out.push(n);
      continue;
    }
    one.facts.push(...n.facts);
    one.lines.push(...n.lines);
    one.docs.push(...n.docs.filter((d) => !one.docs.some((x) => x.url === d.url)));
  }
  return out;
};

// ------------------------------------------------------------ as a card ------

export const factOf = <K extends Said['kind']>(n: Named, kind: K): Extract<Fact, { kind: K }> | undefined => n.facts.find((f) => f.kind === kind) as Extract<Fact, { kind: K }> | undefined;

/** Points without two that say the same. */
export const pointsOf = (n: Named, kind: 'liked' | 'complaint' | 'dish', max: number): TripPoint[] => {
  const out: TripPoint[] = [];
  for (const f of n.facts) {
    if (f.kind !== kind || out.length >= max) continue;
    if (out.some((p) => plain(p.text) === plain(f.text) || plain(p.text).includes(plain(f.text)))) continue;
    out.push({ text: f.text, src: f.src });
  }
  return out;
};

/** The score most guests stand behind. */
export const bestRating = (n: Named): TripRating | undefined => {
  const all = n.facts.filter((f): f is Extract<Fact, { kind: 'rating' }> => f.kind === 'rating').sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const r = all[0];
  return r && { value: r.value, outOf: r.outOf, ...(r.count ? { count: r.count } : {}), platform: r.platform, src: r.src };
};

export const slug = (s: string): string => plain(s).replace(/ /g, '-').slice(0, 40) || 'place';

/** The stops worth a web search of their own: search quotas are shared, so the longest stays come first. */
export const stopsToResearch = (stops: TripPlace[], max: number): TripPlace[] =>
  stops.length <= max ? stops : [...stops].sort((a, b) => (b.nights ?? 1) - (a.nights ?? 1)).slice(0, max).sort((a, b) => stops.indexOf(a) - stops.indexOf(b));

/**
 * A board has room for 90 sources, and one hotel's price, score and complaints are often four sentences of one page.
 * Those become one source with the sentences side by side, still in the page's own words. Changes `src` in place.
 */
export const packSources = (book: SourceBook, uses: ({ src: string[] } | null | undefined)[]): void => {
  const packs: { url: string; words: string[]; first: NonNullable<ReturnType<SourceBook['get']>>; users: { src: string[] }[] }[] = [];
  for (const u of new Set(uses)) {
    const s = u?.src.length === 1 ? book.get(u.src[0]) : undefined;
    if (!u || !s?.snippet) continue;
    const words = s.snippet;
    const pack = packs.find((p) => p.url === s.url && (p.words.some((w) => w.includes(words)) || p.words.join(' … ').length + words.length <= 380));
    if (!pack) packs.push({ url: s.url, words: [words], first: s, users: [u] });
    else {
      const shorter = pack.words.findIndex((w) => words.includes(w));
      if (shorter >= 0) pack.words[shorter] = words;
      else if (!pack.words.some((w) => w.includes(words))) pack.words.push(words);
      pack.users.push(u);
    }
  }
  for (const { url, words, first, users } of packs) {
    if (users.length < 2) continue;
    const src = book.src({ url, title: first.title, snippet: words.join(' … '), publishedAt: first.publishedAt, credit: first.credit });
    if (src.length) users.forEach((u) => (u.src = src));
  }
};

/** The best of every town first, then the second of each: a board that has to be cut never loses its last town whole. */
export const inTurns = <T>(lists: T[][]): T[] =>
  Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();

/** A town visited twice is looked up once. */
export const townsOf = (stops: TripPlace[]): TripPlace[] => stops.filter((s, i) => !stops.slice(0, i).some((o) => plain(o.name) === plain(s.name) && km(o, s) < 5));

/** Pages that never hold readable reviews. */
export const NO_REVIEWS = /^https?:\/\/(?:[\w-]+\.)*(?:pinterest|facebook|instagram|tiktok|youtube|twitter|x)\.com\//i;

/** A piece of work with its own time limit: what came too late is `instead`. A stopped run still stops. */
export const inTime = async <T, U>(work: Promise<T>, ms: number, instead: U, signal: AbortSignal): Promise<T | U> => {
  try {
    return await waitFor(work, ms, signal);
  } catch (err) {
    if (signal.aborted) throw err;
    return instead;
  }
};

export const many = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
export const sentence = (parts: (string | false | undefined)[]): string => {
  const said = parts.filter(Boolean).join(', ');
  return said ? `${said[0].toUpperCase()}${said.slice(1)}.` : '';
};

/** What the map says about a place, as a source: the tags a reader can check on its page. */
export const osmSource = (p: OsmPlace, tags: RegExp): SourceInput => ({
  url: osmUrl(p),
  title: `${p.name} on OpenStreetMap`,
  snippet: [`name=${p.name}`, ...Object.entries(p.tags).filter(([k]) => k !== 'name' && tags.test(k)).map(([k, v]) => `${k}=${v}`)].join(', '),
  credit: OSM_CREDIT
});

/** The place's own site, when the map has a safe address for it. */
export const ownSite = (tags: Record<string, string>): TripLink | null => {
  const url = (tags.website ?? tags['contact:website'] ?? tags.url ?? '').trim();
  const host = /^https:\/\/[^\s{}<>"]+$/i.test(url) ? siteOf(url) : '';
  return host.includes('.') ? { label: 'Its own website', provider: host, template: url } : null;
};
