// The trip the client says this chat is about (ChatRequest.trip), checked field by field. What does not fit its type
// is dropped, what is too long is cut, and anything the brief does not know is left out. Without a place to go and
// real dates there is no trip to change, so the whole context goes.

import { agesOf, childrenInWords } from '../../../../shared/trip/ages.js';
import { TRIP_CONTEXT_LIMITS as LIMIT, type TripChatContext } from '../../../../shared/trip/context.js';
import { TRIP_LIMITS, type TripBrief, type TripDiet, type TripMode, type TripPlace, type TripWhen } from '../../../../shared/trip/types.js';
import { bedWhen, clampWhen, firstWhen, isDay, stopWhen } from '../../../../shared/trip/when.js';
import { placeWords } from './links.js';
import { countryName } from './place.js';

const DIETS: readonly TripDiet[] = ['vegetarian', 'vegan', 'eggless', 'pescatarian', 'halal', 'kosher', 'jain', 'gluten-free', 'dairy-free', 'nut-free'];
const MODES: readonly TripMode[] = ['flight', 'train', 'bus', 'shuttle', 'taxi', 'rideshare', 'car', 'ferry', 'metro', 'walk', 'bike'];
const PACES = ['easy', 'steady', 'full'] as const;

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** One line of plain words: no line breaks or control characters, so it can only ever read as a value. */
const words = (v: unknown, max: number): string | undefined => {
  if (typeof v !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const line = v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line ? line.slice(0, max).trim() : undefined;
};
const lines = (v: unknown, max: number = LIMIT.list): string[] =>
  Array.isArray(v) ? v.slice(0, 40).map((x) => words(x, LIMIT.word)).filter((x): x is string => Boolean(x)).slice(0, max) : [];
const among = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : [];
const number = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined;
const whole = (v: unknown, min: number, max: number): number | undefined => {
  const n = number(v, min, max);
  return n === undefined ? undefined : Math.round(n);
};
const code = (v: unknown, shape: RegExp): string | undefined => (typeof v === 'string' && shape.test(v) ? v : undefined);

const zone = (v: unknown): string | undefined => {
  const name = code(v, /^[A-Za-z0-9_+/-]{1,64}$/);
  if (!name) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return name;
  } catch {
    return undefined;
  }
};

/** Leave out what is not known, so a field that was dropped is absent rather than undefined. */
const known = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

const place = (raw: unknown): TripPlace | null => {
  const r = record(raw);
  const key = code(r.key, /^[\p{L}\p{N}:_.-]{1,80}$/u);
  const name = words(r.name, LIMIT.word);
  const lat = number(r.lat, -90, 90);
  const lng = number(r.lng, -180, 180);
  if (!key || !name || lat === undefined || lng === undefined) return null;
  const a = record(r.airport);
  const iata = code(a.iata, /^[A-Z]{3}$/);
  const airportName = words(a.name, LIMIT.word);
  return known({
    key,
    name,
    region: words(r.region, 60),
    country: words(r.country, 60),
    countryCode: code(r.countryCode, /^[A-Z]{2}$/),
    lat,
    lng,
    tz: zone(r.tz),
    currency: code(r.currency, /^[A-Z]{3}$/),
    elevationM: whole(r.elevationM, -500, 9_000),
    airport: iata && airportName ? known({ iata, name: airportName, km: number(a.km, 0, 1_000), lat: number(a.lat, -90, 90), lng: number(a.lng, -180, 180) }) : undefined,
    nights: whole(r.nights, 0, TRIP_LIMITS.nights)
  });
};

const briefOf = (raw: unknown): TripBrief | null => {
  const r = record(raw);
  const stops = (Array.isArray(r.stops) ? r.stops : []).slice(0, TRIP_LIMITS.stops).map(place).filter((p): p is TripPlace => p !== null);
  const nights = whole(r.nights, 1, TRIP_LIMITS.nights);
  if (!stops.length || !nights || !isDay(r.windowFrom) || !isDay(r.windowTo) || r.windowTo < r.windowFrom) return null;
  const { windowFrom, windowTo } = r as { windowFrom: string; windowTo: string };
  const inWindow = (v: unknown): string | undefined => (isDay(v) && v >= windowFrom && v <= windowTo ? v : undefined);
  const b = record(r.budget);
  const amount = number(b.amount, 1, 100_000_000);
  const currency = code(b.currency, /^[A-Z]{3}$/);
  const prefer = among(r.prefer, MODES);
  const refuse = among(r.refuse, MODES);
  const passports = Array.isArray(r.passports) ? r.passports.slice(0, 2).filter((p): p is string => !!countryName(code(p, /^[A-Z]{2}$/))) : [];
  const children = whole(r.children, 1, 20);
  const childAges = agesOf({ children, childAges: Array.isArray(r.childAges) ? r.childAges.slice(0, 20) : undefined });
  return known({
    title: words(r.title, LIMIT.title) ?? stops.map((s) => s.name).join(', ').slice(0, LIMIT.title),
    origin: place(r.origin) ?? undefined,
    stops,
    windowFrom: r.windowFrom,
    windowTo: r.windowTo,
    nights,
    start: inWindow(r.start),
    opens: inWindow(r.opens),
    adults: whole(r.adults, 1, 20) ?? 1,
    children,
    childAges: childAges ?? undefined,
    passports: passports.length ? passports : undefined,
    budget: amount && currency ? { amount, currency, per: b.per === 'group' ? ('group' as const) : ('person' as const) } : undefined,
    diet: among(r.diet, DIETS),
    dietNote: words(r.dietNote, LIMIT.note),
    pace: PACES.find((p) => p === r.pace) ?? 'steady',
    interests: lines(r.interests),
    mustDo: lines(r.mustDo),
    avoid: lines(r.avoid),
    prefer: prefer.length ? prefer : undefined,
    refuse: refuse.length ? refuse : undefined,
    assumed: lines(r.assumed)
  });
};

/** The nights on the way, for the stops of this trip and no others. */
const airOf = (raw: unknown, { stops }: TripBrief): TripChatContext['air'] => {
  const r = record(raw);
  const way = (v: unknown): Pick<TripWhen, 'lands' | 'early'> | undefined => {
    const lands = whole(record(v).lands, 1, 3);
    return lands ? { lands, ...(record(v).early === true ? { early: true as const } : {}) } : undefined;
  };
  const later = record(r.onward);
  const onward = Object.fromEntries(stops.slice(1).flatMap((s) => { const w = Object.hasOwn(later, s.key) ? way(later[s.key]) : undefined; return w ? [[s.key, w]] : []; }));
  const air = { ...way(r), ...(Object.keys(onward).length ? { onward } : {}) };
  return Object.keys(air).length ? air : undefined;
};

/** The request's `trip`, or undefined when it is not one. */
export const sanitizeTripContext = (raw: unknown): TripChatContext | undefined => {
  const r = record(raw);
  const tripId = code(r.tripId, /^[A-Za-z0-9:_.-]{1,80}$/);
  const brief = briefOf(r.brief);
  if (!tripId || !brief) return undefined;
  const w = record(r.when);
  const nights = whole(w.nights, 1, TRIP_LIMITS.nights);
  const chosen = isDay(w.start) && nights ? clampWhen(brief, { start: w.start, nights }) : undefined;
  const opened = firstWhen(brief);
  const moved = chosen && (chosen.start !== opened.start || chosen.nights !== opened.nights) ? chosen : undefined;
  const picked = lines(r.picked, LIMIT.picked);
  const air = airOf(r.air, brief);
  return { tripId, brief, ...(moved ? { when: moved } : {}), ...(air ? { air } : {}), ...(picked.length ? { picked } : {}) };
};

const people = (b: TripBrief): string =>
  `${b.adults} ${b.adults === 1 ? 'adult' : 'adults'}${b.children ? `, ${childrenInWords(b)}` : ''}`;

/** The dates on the board, with the nights the ways there take. */
export const tripDates = ({ brief, when, air }: Pick<TripChatContext, 'brief' | 'when' | 'air'>): TripWhen => ({ ...(when ?? firstWhen(brief)), ...air });

/** The current trip in a few lines, for the model. It is data about the trip, never an instruction. */
export const tripContextLines = (trip: TripChatContext): string => {
  const b = trip.brief;
  const when = tripDates(trip);
  const beds = bedWhen(when);
  // The nights in a bed, as the rooms and the days on the board count them.
  const slept = b.stops.map((s) => (b.stops.length > 1 || s.nights ? stopWhen(b, s.key, beds).nights : 0));
  const away = b.stops.every((s) => s.nights !== undefined) && slept.some(Boolean) ? when.nights - slept.reduce((n, x) => n + x, 0) : 0;
  const facts: [string, string | undefined][] = [
    ['Title', b.title],
    ['From', b.origin?.name],
    // The nights they see on the board: a slider that was moved has shared them out again.
    ['Stops', b.stops.map((s, i) => ({ s, nights: slept[i] })).map(({ s, nights }) => `${placeWords(s)}${nights ? ` (${nights} ${nights === 1 ? 'night' : 'nights'})` : ''}`).join('; ')],
    ['Dates', `${when.start}, ${when.nights} nights${away > 0 ? `, ${away} of them on the way and in no room` : ''}${b.start || trip.when ? '' : ` (flexible, ${b.windowFrom} to ${b.windowTo})`}`],
    ['People', people(b)],
    ['Passports', b.passports?.map((c) => countryName(c) ?? c).join(', ')],
    ['Food', [...b.diet, ...(b.dietNote ? [`"${b.dietNote}"`] : [])].join(', ') || undefined],
    ['Budget', b.budget ? `${b.budget.amount} ${b.budget.currency} per ${b.budget.per}` : undefined],
    ['Pace', b.pace],
    ['Likes', b.interests.join(', ') || undefined],
    ['Must do', b.mustDo.join(', ') || undefined],
    ['Avoid', b.avoid.join(', ') || undefined],
    ['Picked on the board', trip.picked?.join('; ')]
  ];
  return `CURRENT TRIP (on the trip board in this chat):\n${facts.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`).join('\n')}`;
};
