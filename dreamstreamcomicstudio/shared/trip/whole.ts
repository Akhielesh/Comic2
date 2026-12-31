// A board as it may come back from storage: written by an older version of the app, changed by hand, or cut on its way.
// One missing list inside one hotel must not take the whole page away. Lists that are not there become empty ones, and an
// entry without what makes it one (a hotel without a name, a price without a figure) is left out. Nothing is made up.
// A whole board comes back as the very same object, part by part, so nothing is drawn again for it.
import type { TripBoardData } from './types.js';

type Rec = Record<string, unknown>;
/** The value as it can be used: the same one when it is whole, a repaired copy, or undefined when it is of no use. */
type Fix = (v: unknown) => unknown;
/** Left out of the thing it belongs to instead of taking that with it. */
interface May { may: Fix }

const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);
const text: Fix = (v) => (typeof v === 'string' ? v : undefined);
/** A name or a key: there, and not empty. */
const name: Fix = (v) => (typeof v === 'string' && v ? v : undefined);
const like = (words: RegExp): Fix => (v) => (typeof v === 'string' && words.test(v) ? v : undefined);
const num: Fix = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
/** "2027-05-10", and what may be left out of it: "05-10" comes back every year, "2027-05" is a whole month. */
const day = like(/^\d{4}-\d\d-\d\d$/);
const yearly = like(/^(?:\d{4}-)?\d\d-\d\d$/);
const month = like(/^(?:\d{4}-)?\d\d$/);
const or = (fix: Fix, other: unknown): Fix => (v) => fix(v) ?? other;
const may = (fix: Fix): May => ({ may: fix });
const among = (...words: string[]): Fix => (v) => (words.includes(v as string) ? v : undefined);

const listOf = (fix: Fix): Fix => (v) => {
  if (!Array.isArray(v)) return [];
  const out = v.map(fix).filter((x) => x !== undefined);
  return out.length === v.length && out.every((x, i) => x === v[i]) ? v : out;
};
const shape = (fields: Record<string, Fix | May>): Fix => {
  const all = Object.entries(fields).map(([key, f]) => (typeof f === 'function' ? { key, fix: f, must: true } : { key, fix: f.may, must: false }));
  return (v) => {
    if (!isRec(v)) return undefined;
    let out = v;
    for (const { key, fix, must } of all) {
      if (!must && v[key] === undefined) continue;
      const good = fix(v[key]);
      if (good === v[key] && good !== undefined) continue;
      if (good === undefined && must) return undefined;
      if (out === v) out = { ...v };
      if (good === undefined) delete out[key];
      else out[key] = good;
    }
    return out;
  };
};

const src = listOf(name);
const texts = listOf(name);
/** Words that may be missing, and are left out when they are no words. */
const says = (...keys: string[]): Record<string, May> => Object.fromEntries(keys.map((k) => [k, may(text)]));
const clock = may(like(/^\d{4}-\d\d-\d\dT\d\d:\d\d/));
const basis = among('live', 'seen', 'published', 'reported', 'estimate');
const mode = among('flight', 'train', 'bus', 'shuttle', 'taxi', 'rideshare', 'car', 'ferry', 'metro', 'walk', 'bike');
const section = among('climate', 'flights', 'ground', 'stays', 'food', 'sights', 'calendar', 'entry', 'money', 'news', 'photos', 'days');
const lead = shape({ n: num, unit: among('day', 'week', 'month') });
const links = listOf(shape({ label: name, provider: or(text, ''), template: name }));
const points = listOf(shape({ text: name, src }));
/** Without how it is known or what it is for, a figure says nothing. */
const price = { low: num, high: may(num), currency: name, per: among('person', 'group', 'night', 'ride', 'day', 'ticket', 'meal'), basis, when: may(like(/^\d{4}-\d\d(?:-\d\d)?$/)), ...says('covers', 'how'), src };
const rating = shape({ value: num, outOf: num, count: may(num), platform: or(text, ''), src });
const image = shape({ url: name, thumb: may(name), alt: or(text, ''), credit: or(text, ''), pageUrl: or(text, '') });
/** What a place to sleep, to eat and to see have in common. */
const place = { key: name, name, placeKey: or(text, ''), lat: may(num), lng: may(num), price: may(shape(price)), rating: may(rating), image: may(image), pros: points, cons: points, links, ...says('area', 'kind', 'cuisine', 'matchWhy', 'why', 'note'), src };
const town = { key: name, name, nights: may(num), airport: may(shape({ iata: name, name: or(text, '') })), ...says('region', 'country', 'countryCode', 'tz', 'currency') };
const spread = shape({ low: num, mid: num, high: num });

const board = shape({
  brief: shape({
    start: may(day), opens: may(day), ...says('dietNote'),
    stops: listOf(shape(town)),
    origin: may(shape(town)),
    adults: or(num, 1), children: may(num), childAges: may(listOf(num)), budget: may(shape({ amount: num, currency: name, per: or(among('person', 'group'), 'group') })),
    passports: may(texts), diet: texts, pace: or(among('easy', 'steady', 'full'), 'steady'), interests: texts, mustDo: texts, avoid: texts, assumed: texts,
    prefer: may(listOf(mode)), refuse: may(listOf(mode))
  }),
  status: listOf(shape({ key: section, state: among('waiting', 'working', 'ready', 'partial', 'none') })),
  sources: listOf(shape({ key: name, url: name, title: or(text, ''), site: or(text, ''), readAt: or(text, ''), ...says('snippet', 'publishedAt', 'credit') })),
  climate: listOf(shape({ placeKey: name, weeks: listOf(shape({ week: num, highC: spread, lowC: spread, wet: num, rainMm: num })), years: or(text, ''), ...says('caution'), src })),
  forecast: listOf(shape({ placeKey: name, date: day, highC: num, lowC: num, rainChance: may(num), ...says('text'), src })),
  legs: listOf(shape({
    key: name, from: name, to: name, fromName: or(text, ''), toName: or(text, ''), kind: or(among('main', 'between', 'local'), 'local'), order: may(texts),
    options: listOf(shape({ key: name, mode, name, minutes: may(num), minutesBasis: may(basis), km: may(num), stops: may(num), price: may(shape(price)), pros: points, cons: points, links, flights: may(texts), layovers: may(listOf(shape({ at: name, minutes: num, ...says('name', 'next') }))), departs: clock, arrives: clock, lands: may(num), ...says('runs'), src }))
  })),
  monthPrices: listOf(shape({ ...price, month, what: among('flight', 'stay') })),
  stays: listOf(shape({ ...place, fits: may(points) })),
  food: listOf(shape({ ...place, match: or(among('all', 'marked', 'said', 'ask'), 'ask'), hours: may(name) })),
  sights: listOf(shape({ ...place, hours: may(name), minutes: may(num), bookAhead: may(shape({ text: name, src, lead: may(lead) })) })),
  events: listOf(shape({ key: name, name, from: yearly, to: yearly, kind: or(among('holiday', 'festival', 'closure', 'season', 'event'), 'event'), ...says('placeKey', 'effect'), src })),
  moods: listOf(shape({ month: num, crowds: may(among('quiet', 'normal', 'busy')), ...says('text'), src })),
  notes: listOf(shape({
    key: name, topic: among('visa', 'passport', 'advice', 'health', 'safety', 'money', 'power', 'phone', 'transport', 'custom', 'altitude', 'law'), text: name,
    lead: may(lead), validity: may(shape({ months: num, from: among('arrival', 'departure') })), tone: may(among('ok', 'care', 'stop')), ...says('level'), src
  })),
  rates: listOf(shape({ from: name, to: name, rate: num, ...says('date'), src })),
  budget: may(shape({
    currency: name, missing: texts,
    lines: listOf(shape({ key: name, label: name, low: num, high: num, basis: or(basis, 'estimate'), how: or(text, ''), scales: or(among('fixed', 'nights', 'month-flight', 'month-stay'), 'fixed'), src }))
  })),
  news: listOf(shape({ key: name, title: name, url: name, site: or(text, ''), ...says('publishedAt', 'snippet') })),
  photos: listOf(image),
  days: listOf(shape({
    key: name, n: num, title: or(text, ''), ...says('placeKey'),
    items: listOf(shape({
      key: name, part: or(among('morning', 'midday', 'afternoon', 'evening'), 'morning'), kind: or(among('travel', 'sight', 'food', 'stay', 'free', 'tip'), 'tip'), title: or(text, ''),
      hop: may(shape({ mode, minutes: num, km: num })), ...says('ref', 'note')
    }))
  })),
  phrase: may(shape({ language: name, lang: or(text, ''), text: name, means: or(text, '') })),
  gaps: listOf(shape({ key: name, section, text: name, links, ...says('placeKey') }))
});

/** Every list inside the board, the brief and its parts is there. The caller has seen to the version, the ids and the dates. */
export const wholeTrip = (raw: object): TripBoardData | null => (board(raw) as TripBoardData | undefined) ?? null;
