// A trip, from the person's own stops, bags and spending.
import { addDays, daysBetween, findDate, findTime, makeDay, monthIndex, without } from './dates.js';
import { parseAmount } from './money.js';
import type { StopKind, TripData, TripStop } from './types.js';

export type TripPhase = 'unset' | 'before' | 'during' | 'after';
export const tripPhase = (t: TripData, today: string): TripPhase => (!t.start || !t.end ? 'unset' : today < t.start ? 'before' : today > t.end ? 'after' : 'during');
/** 1 on the first day. */
export const tripDay = (t: TripData, day: string): number => daysBetween(t.start, day) + 1;
export const tripLength = (t: TripData): number => (t.start && t.end ? daysBetween(t.start, t.end) + 1 : 0);

export const bySchedule = (a: TripStop, b: TripStop): number => a.date.localeCompare(b.date) || (a.time ?? '99').localeCompare(b.time ?? '99');
export const stopsOn = (t: TripData, day: string): TripStop[] => t.stops.filter((s) => s.date === day).sort(bySchedule);
/** The place slept in that night. */
export const stayOn = (t: TripData, day: string): TripStop | null => t.stops.find((s) => s.kind === 'stay' && s.date <= day && (s.endDate ? day < s.endDate || s.date === day : s.date === day)) ?? null;

export interface TripDay { day: string; stops: TripStop[]; stay: TripStop | null; inside: boolean }
/** Every day of the trip, with any stop that falls outside it kept on its own day. */
export const tripDays = (t: TripData): TripDay[] => {
  const days = new Set<string>();
  if (t.start && t.end) for (let d = t.start, i = 0; d <= t.end && i < 120; d = addDays(d, 1), i++) days.add(d);
  for (const s of t.stops) days.add(s.date);
  return [...days].sort().map((day) => ({ day, stops: stopsOn(t, day), stay: stayOn(t, day), inside: !!t.start && day >= t.start && day <= t.end }));
};

/** What is happening or next, by the clock. `now` is HH:MM. */
export const nextStop = (t: TripData, today: string, now: string): TripStop | null => {
  const open = t.stops.filter((s) => !s.done && s.kind !== 'stay').sort(bySchedule);
  return open.find((s) => s.date > today || (s.date === today && (!s.time || s.time >= now))) ?? null;
};
export const nextBooking = (t: TripData, today: string, now: string): TripStop | null =>
  t.stops.filter((s) => ['flight', 'train', 'stay'].includes(s.kind) && (s.date > today || (s.date === today && (!s.time || s.time >= now)))).sort(bySchedule)[0] ?? null;

export interface TripMoney {
  budget?: number;
  spent: number;
  /** Bookings priced in the home currency. */
  booked: number;
  left?: number;
  /** Bookings in another currency: listed, never converted, because the app has no rate for them here. */
  other: { currency: string; total: number }[];
  byKind: { kind: string; total: number }[];
  perDayLeft?: number;
}
export const tripMoney = (t: TripData, today: string): TripMoney => {
  const spent = t.expenses.reduce((s, e) => s + e.amount, 0);
  let booked = 0;
  const other = new Map<string, number>();
  const kinds = new Map<string, number>();
  const bump = (k: string, n: number) => kinds.set(k, (kinds.get(k) ?? 0) + n);
  for (const s of t.stops) {
    if (!s.cost) continue;
    const c = s.currency ?? t.homeCurrency;
    if (c === t.homeCurrency) {
      booked += s.cost;
      bump(EXPENSE_FOR_STOP[s.kind], s.cost);
    } else other.set(c, (other.get(c) ?? 0) + s.cost);
  }
  for (const e of t.expenses) bump(e.kind, e.amount);
  const left = t.budget === undefined ? undefined : t.budget - spent - booked;
  const daysLeft = t.end ? daysBetween(today > t.start ? today : t.start, t.end) + 1 : 0;
  return {
    budget: t.budget, spent, booked, left,
    other: [...other].map(([currency, total]) => ({ currency, total })),
    byKind: [...kinds].map(([kind, total]) => ({ kind, total })).sort((a, b) => b.total - a.total),
    perDayLeft: left !== undefined && left > 0 && daysLeft > 0 ? left / daysLeft : undefined
  };
};

export const EXPENSE_KINDS = ['Flights', 'Trains', 'Stays', 'Food', 'Getting around', 'Things to do', 'Shopping', 'Other'] as const;
const EXPENSE_FOR_STOP: Record<StopKind, string> = { flight: 'Flights', train: 'Trains', stay: 'Stays', food: 'Food', see: 'Things to do', other: 'Other' };
export const expenseKind = (label: string): string => {
  const has = (re: RegExp) => re.test(label);
  if (has(/\b(taxi|uber|lyft|metro|bus|tram|tuk|car|fuel|parking|ferry|scooter|bike|transit|subway|pass)\b/i)) return 'Getting around';
  if (has(/\b(flight|airline|baggage|bag fee|seat)\b/i)) return 'Flights';
  if (has(/\b(train|rail|jr)\b/i)) return 'Trains';
  if (has(/\b(hotel|hostel|airbnb|ryokan|room|stay)\b/i)) return 'Stays';
  if (has(/\b(lunch|dinner|breakfast|brunch|coffee|cafe|ramen|sushi|bar|beer|wine|snacks?|food|restaurant|ice cream|gelato|drinks?|tapas|pizza|groceries)\b/i)) return 'Food';
  if (has(/\b(ticket|museum|tour|temple|entry|admission|show|concert|park|class|gallery|castle)\b/i)) return 'Things to do';
  if (has(/\b(gift|souvenir|clothes|shop|shopping|market)\b/i)) return 'Shopping';
  return 'Other';
};

const KIND_WORDS: [StopKind, RegExp][] = [
  ['flight', /\b([Ff]light|fly|flies|[Aa]irlines?|[Aa]irways|boarding|depart(?:s|ure)?s? from .*airport|[A-Z]{2}\s?\d{2,4}\b(?=.*(?:[A-Z]{3}|flight)))/],
  ['flight', /\bflight\b|\bairport\b/i],
  ['train', /\b(train|rail|tram|metro|subway|shinkansen|eurostar|amtrak|tgv|ice \d|platform)\b/i],
  ['stay', /\b(hotel|hostel|inn|airbnb|ryokan|resort|check[- ]?in|check[- ]?out|apartment|guesthouse|lodge|accommodation|nights?)\b/i],
  ['food', /\b(lunch|dinner|breakfast|brunch|restaurant|cafe|coffee|ramen|sushi|tapas|bar|bistro|izakaya|food|reservation for|table for)\b/i],
  ['see', /\b(museum|temple|shrine|tour|park|garden|castle|palace|gallery|market|tower|beach|hike|walk|zoo|aquarium|cathedral|church|monastery|basilica|mosque|abbey|ruins|exhibition|monument|viewpoint|show|concert|class|visit|teamlab|louvre|festival)\b/i]
];
export const stopKind = (text: string): StopKind => KIND_WORDS.find(([, re]) => re.test(text))?.[0] ?? 'other';
export const isOutdoors = (text: string): boolean => /\b(park|garden|beach|hike|hiking|walk|walking tour|market|viewpoint|picnic|boat|cruise|castle|zoo|festival|bike|cycling|snorkel|surf|ski|outdoor|trail|waterfall)\b/i.test(text);

const REF = /\b(?:conf(?:irmation)?(?:\s*(?:code|number|no\.?|#))?|booking(?:\s*(?:ref(?:erence)?|code|number|no\.?|id))?|reservation(?:\s*(?:code|number|no\.?|id))?|ref(?:erence)?|pnr|record locator|locator|ticket)\s*(?:is)?\s*[:#]?\s*([A-Z0-9][A-Z0-9-]{4,14})\b/i;
/** A booking code only where the text calls it one, and only when it looks like a code. */
export const findRef = (text: string): { ref: string; start: number; end: number } | null => {
  const m = REF.exec(text);
  if (!m || !(/\d/.test(m[1]) || /^[A-Z]{5,8}$/.test(m[1]))) return null;
  return { ref: m[1].toUpperCase(), start: m.index, end: m.index + m[0].length };
};

/** "Fri 14:00 teamLab at Toyosu", read into a stop. The day falls back to the one the person is looking at. */
export const parseQuickStop = (text: string, o: { today: string; trip: TripData; day?: string }): Omit<TripStop, 'id'> | null => {
  const raw = text.trim();
  if (!raw) return null;
  const base = o.trip.start && o.today < o.trip.start ? o.trip.start : o.today;
  const nth = /\bday\s+(\d{1,2})\b/i.exec(raw);
  const date = nth && o.trip.start ? { day: addDays(o.trip.start, Number(nth[1]) - 1), start: nth.index, end: nth.index + nth[0].length } : findDate(raw, { today: base });
  const time = findTime(raw);
  const ref = findRef(raw);
  const cost = /(?:^|\s)([$\u20ac\u00a3\u00a5]\s?\d[\d.,]*)/.exec(raw);
  const costSpan = cost ? { start: cost.index, end: cost.index + cost[0].length } : null;
  const title = without(raw, [date, time, ref, costSpan]);
  if (!title) return null;
  const place = /\s(?:at|@)\s(.{3,60})$/i.exec(title);
  const kind = stopKind(raw);
  const amount = cost ? parseAmount(cost[1]) : null;
  const cur = cost ? { $: 'USD', '\u20ac': 'EUR', '\u00a3': 'GBP', '\u00a5': 'JPY' }[cost[1][0]] : undefined;
  return {
    date: date?.day ?? o.day ?? base,
    ...(time ? { time: time.time } : {}),
    ...(time?.endTime ? { endTime: time.endTime } : {}),
    title: title[0].toUpperCase() + title.slice(1, 120),
    kind,
    ...(place ? { place: place[1] } : {}),
    ...(isOutdoors(raw) ? { outdoors: true } : {}),
    ...(ref ? { ref: ref.ref } : {}),
    ...(amount ? { cost: amount, currency: cur ?? o.trip.homeCurrency } : {})
  };
};

/** A starting list, added only when the person presses for it. */
export const packingStarter = (t: TripData): { text: string; group: string }[] => {
  const n = tripLength(t);
  const abroad = !!t.country || (!!t.localCurrency && t.localCurrency !== t.homeCurrency);
  const list: [string, string][] = [
    ...(abroad ? ([['Passport', 'Documents'], ['Plug adapter', 'Tech']] as [string, string][]) : []),
    ['Tickets and bookings', 'Documents'], ['Wallet and cards', 'Documents'],
    ['Phone charger', 'Tech'], ['Headphones', 'Tech'],
    [n > 1 ? `Underwear and socks, ${Math.min(n + 1, 8)} pairs` : 'Change of clothes', 'Clothes'], [n > 1 ? `Tops, ${Math.min(n, 6)}` : 'Extra top', 'Clothes'], ['Something warm', 'Clothes'],
    ['Toothbrush and toothpaste', 'Toiletries'], ['Medicine', 'Toiletries']
  ];
  return list.map(([text, group]) => ({ text, group }));
};
const PACK_GROUPS: [string, RegExp][] = [
  ['Documents', /\b(passport|visa|ticket|tickets|bookings?|id|insurance|licen[cs]e|wallet|cards?|cash|documents?)\b/i],
  ['Tech', /\b(charger|cable|phone|laptop|camera|adapter|headphones?|power ?bank|kindle|ipad|tablet|batter(?:y|ies)|sim)\b/i],
  ['Toiletries', /\b(toothbrush|toothpaste|medicine|sunscreen|sunblock|deodorant|shampoo|razor|contact lens(?:es)?|makeup|plasters|pills|toiletries|lotion|floss)\b/i],
  ['Clothes', /\b(socks?|underwear|shirts?|tops?|t-?shirts?|jeans|trousers|pants|shorts|jacket|coat|hat|gloves|scarf|dress|shoes|boots|sandals|swim(?:suit|wear)?|pyjamas|pajamas|sweater|hoodie|umbrella|raincoat|belt)\b/i]
];
export const packGroup = (text: string): string => PACK_GROUPS.find(([, re]) => re.test(text))?.[0] ?? 'Other';

/** "Lisbon 9 to 14 Jan", "Tokyo Mar 3 - Mar 12". Null without a place and a day. */
export const parseQuickTrip = (text: string, today: string): { destination: string; start: string; end: string } | null => {
  const s = text.trim();
  const short = /\b(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|\u2013|to)\s*(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\b\.?(?:\s+(\d{4}))?/.exec(s) ?? null;
  const flipped = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|\u2013|to)\s*(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(\d{4}))?(?!\s*[A-Za-z]{3,9}\s+\d)/.exec(s);
  const m = short && monthIndex(short[3]) >= 0 ? { a: +short[1], b: +short[2], mo: monthIndex(short[3]) + 1, y: short[4], at: short } : flipped && monthIndex(flipped[1]) >= 0 ? { a: +flipped[2], b: +flipped[3], mo: monthIndex(flipped[1]) + 1, y: flipped[4], at: flipped } : null;
  let start: string | undefined;
  let end: string | undefined;
  let place = '';
  if (m) {
    const on = (y: number, d: number) => makeDay(y, m.mo, d) ?? undefined;
    let y = m.y ? +m.y : +today.slice(0, 4);
    if (!m.y && (on(y, m.b) ?? '') < today) y++;
    start = on(y, m.a);
    end = on(y, m.b);
    place = without(s, [{ start: m.at.index, end: m.at.index + m.at[0].length }]);
  } else {
    const a = findDate(s, { today, lean: 'future' });
    if (!a) return null;
    const rest = s.slice(a.end);
    const b = findDate(rest, { today: a.day, lean: 'future' });
    start = a.day;
    end = b?.day ?? a.day;
    place = without(s, [a, b && { start: a.end + b.start, end: a.end + b.end }]).replace(/\s*(?:to|until|till|-|\u2013)\s*$/i, '').replace(/^\s*(?:to)\s/i, '');
  }
  place = place.replace(/\b(?:trip|holiday|vacation)\b\s*(?:to|in)?/gi, ' ').replace(/^\s*(?:to|in)\s/i, '').replace(/\s+(?:from|to|on)?\s*$/i, '').replace(/\s+/g, ' ').trim();
  if (!start || !end || end < start || !place || daysBetween(start, end) > 365) return null;
  return { destination: place[0].toUpperCase() + place.slice(1, 60), start, end };
};
/** "18.50 dinner at Ramiro" in the trip's home currency. */
export const parseQuickExpense = (text: string, today: string): { label: string; amount: number; kind: string; date: string } | null => {
  const m = /(?:^|\s)[$\u20ac\u00a3\u00a5]?\s?(\d[\d.,]*)(?=\s|$)/.exec(text);
  const amount = m && parseAmount(m[1]);
  if (!m || !amount) return null;
  const rest = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
  const date = findDate(rest, { today, lean: 'past' });
  const label = without(rest, [date]);
  return { label: label ? label[0].toUpperCase() + label.slice(1, 80) : 'Spending', amount: Math.abs(amount), kind: expenseKind(label), date: date?.day ?? today };
};

/** What the plan is still missing, worked out from the trip itself. */
export const tripGaps = (t: TripData): { nights: string[]; emptyDays: string[] } => {
  const days = tripDays(t).filter((d) => d.inside);
  return {
    // The last day has no night.
    nights: days.slice(0, -1).filter((d) => !d.stay && !d.stops.some((s) => (s.kind === 'flight' || s.kind === 'train') && s.endDate && s.endDate > d.day)).map((d) => d.day),
    emptyDays: days.filter((d) => !d.stops.some((s) => s.kind !== 'stay')).map((d) => d.day)
  };
};
