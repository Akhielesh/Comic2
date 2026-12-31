// Where to stay: real places by name, with what guests like and what they complain about.
//
// In this order, for each stop:
//  1. A hotel service, when a key is set: live prices for the dates and guest reviews (LiteAPI, else Google Hotels).
//  2. Pages that review hotels. A small model copies names, prices, scores and opinions; reviews.ts checks that each
//     belongs to the hotel it is given to.
//  3. The map (OpenStreetMap), for where each one stands and its own website. A hotel the map does not know keeps
//     its place on the list, further down, and says so.
//  4. The travel guide's own list, where the first three left a stop with next to nothing. It costs no search, so a
//     trip of many towns has rooms in all of them; each says that no guest was read.

import type { TripBoardData, TripBrief, TripGap, TripMonthPrice, TripPlace, TripPoint, TripPrice, TripStay, TripWhen } from '../../../../../shared/trip/types.js';
import { agesOf, childrenInWords } from '../../../../../shared/trip/ages.js';
import { addDays, bedWhen, endOf, landingOf, monthsBetween, roomsTaken, stopWhen } from '../../../../../shared/trip/when.js';
import { providerRoomToday } from '../../../lib/providerUsage.js';
import { saysDiet } from '../../../lib/travel/diet.js';
import { cityPriceIndex, hotelDetail, hotelRates, LITEAPI_PAGE, liteapiIndexReady, liteapiReady, type LiteDetail, type LiteFees, type LiteHotel } from '../../../lib/travel/liteapi.js';
import { LODGING_FILTER, namedQuery, osmPlaces, type OsmPlace } from '../../../lib/travel/overpass.js';
import { googleHotels, serpapiReady, type SerpHotel } from '../../../lib/travel/serpapi.js';
import { fetchGuide, guideSource, listingWords, type Listing } from '../../../lib/travel/wikivoyage.js';
import { latestRates } from '../../tools/fx.js';
import { accessOf, needsAccess, shutToThem } from '../access.js';
import { nothing, type TripEnv, type TripJob, type TripJobResult } from '../contract.js';
import { dayOfStop, osmLink, placeWords, stayLinks } from '../links.js';
import type { PullDoc } from '../pull.js';
import { isOnPage, monthsFrom } from '../read.js';
import {
  bestRating, factOf, inTime, inTurns, joinNamed, kmBetween, many, NO_REVIEWS, onMap, osmSource, ownSite, packSources, pageMoney, pointsOf, readingPlan, readPlaces, sameName, sentence, siteOf, slug,
  stopsToResearch, tellingWords, tidy, townsOf, type Named
} from '../reviews.js';

/** The run gives everybody about 28 seconds, the look-up of the towns included. */
const JOB_MS = 23_000;
/** Kept back to put the answer together. */
const SPARE_MS = 1_200;
/** Web searches are shared by the whole trip: this many stops get one of their own. */
const MAX_RESEARCHED = 4;
const NEAR_M = 6_000;
/** A hotel outside the town is still its hotel; one in the next town is not. */
const MAP_M = 15_000;

const perStop = (stops: number): number => (stops <= 1 ? 8 : stops === 2 ? 6 : stops === 3 ? 5 : 4);

// ------------------------------------------------------------ the brief ------

type Style = 'budget' | 'mid-range' | 'luxury';
interface Wish {
  style?: Style;
  /** They asked for it in words: then the price decides the order, and the guests' score only keeps the bad ones back. */
  cheap?: true;
  /** About what a night in one room may cost, in the budget's own money. It only picks and sorts, and is never shown. */
  night?: { amount: number; currency: string };
}

/** One room holds three at most: a larger group sees the price of one of its rooms. */
const inRoom = (brief: TripBrief): number => Math.max(1, Math.min(3, brief.adults));
/** The rooms everybody needs, filled as the prices are asked for, so a link and the budget name the same number. */
const roomsOf = (brief: TripBrief): number => roomsTaken(brief, liteapiReady() || serpapiReady() ? `room for ${inRoom(brief)} adults` : '');

const wishOf = async (env: TripEnv): Promise<Wish> => {
  const { brief } = env;
  const words = [...brief.interests, ...brief.mustDo].join(' ');
  // What they said last stands last: "luxury" first and "cheaper" in the next message means cheaper.
  const last = [...words.matchAll(/\b(?:(luxury|luxurious|five[- ]star|5[- ]star|honeymoon)|budget|cheap(?:er|est|ly)?|affordable|inexpensive|less expensive|backpack\w*|hostels?|shoestring)\b/gi)].pop();
  const said: Style | undefined = last ? (last[1] ? 'luxury' : 'budget') : undefined;
  const cheap = said === 'budget' ? { cheap: true as const } : {};
  if (!brief.budget) return { style: said, ...cheap };
  const { amount, currency, per } = brief.budget;
  // About a third of what a trip costs goes on rooms.
  const everybody = brief.adults + (brief.children ?? 0);
  const night = { amount: (amount * (per === 'person' ? everybody : 1) * 0.35) / Math.max(1, brief.nights) / roomsOf(brief), currency };
  if (said) return { style: said, ...cheap, night };
  const usd = currency === 'USD' ? 1 : (await inTime(latestRates(currency, ['USD'], env.signal), 2_000, null, env.signal))?.rates.USD;
  if (!usd) return { night };
  const inUsd = night.amount * usd;
  return { style: inUsd < 60 ? 'budget' : inUsd < 250 ? 'mid-range' : 'luxury', night };
};

/** The nights at one stop, on the dates the board opens with. */
export const nightsAt = (brief: TripBrief, when: TripWhen, index: number): TripWhen => {
  if (brief.stops.length < 2) return when;
  const from = dayOfStop(brief, index);
  const own = brief.stops[index].nights;
  // Nights nobody shared out yet: one night at the start of the trip still gives a real price.
  if (from === null || !own || from >= when.nights) return { start: when.start, nights: Math.max(1, Math.floor(when.nights / brief.stops.length)) };
  return { start: addDays(when.start, from), nights: Math.min(own, when.nights - from) };
};

// ------------------------------------------------------------ why it fits ------

interface Need {
  said: RegExp;
  /** The sentence must also speak of this. */
  about?: RegExp;
}
const FOOD_TALK = /\b(?:breakfasts?|menus?|meals?|kitchens?|dish(?:es)?|restaurants?|food|options?|buffet|cafe|caf[eé])\b/i;

/** What this person asked for that a hotel can have. */
export const needsOf = (brief: TripBrief, stop: TripPlace): ((line: string) => boolean)[] => {
  const words = [...brief.interests, ...brief.mustDo, ...brief.avoid, brief.dietNote ?? ''].join(' ').toLowerCase();
  const needs: Need[] = [];
  if (brief.children) needs.push({ said: /\bfamily (?:rooms?|suites?)\b|\bfamily[- ]friendly\b|\bconnecting rooms?\b|\bkids'? (?:club|pool)\b|\b(?:cribs?|cots?)\b|\bchild(?:ren)?[- ]friendly\b/i });
  if (brief.prefer?.some((m) => m === 'train' || m === 'bus' || m === 'metro')) {
    needs.push({ said: /\b(?:near|next to|close to|beside|opposite|steps from|walk(?:ing distance)? (?:from|to|of)|minutes? from)\b[^.;]{0,40}\b(?:station|railway|metro|subway|bus terminal)\b/i });
  }
  if (brief.prefer?.includes('car')) needs.push({ said: /\bfree (?:on-?site |private )?parking\b|\bparking (?:is )?(?:free|included|on ?site)\b/i });
  if (needsAccess(brief)) {
    // A lift is worth knowing and is no answer to the door: the two are looked for apart.
    needs.push({ said: /\bwheelchairs?\b|\bstep[- ]free\b|\baccessible rooms?\b/i });
    needs.push({ said: /\b(?:lifts?|elevators?)\b/i });
  }
  if (/quiet|noise|noisy|peace|sleep/.test(words)) needs.push({ said: /\b(?:quiet|peaceful|soundproof\w*|calm)\b/i });
  if (/\bpool|swim/.test(words)) needs.push({ said: /\b(?:swimming )?pool\b/i });
  if (/\b(?:pets?|dogs?)\b/.test(words)) needs.push({ said: /\b(?:pet|dog)[- ]friendly\b|\b(?:pets|dogs) (?:are )?(?:allowed|welcome)\b/i });
  if (/\b(?:remote|work|wi-?fi)\b/.test(words)) needs.push({ said: /\b(?:fast|good|great|strong|reliable) (?:wi-?fi|internet)\b|\bcoworking\b|\bdesk\b/i });
  if (/self[- ]cater|own kitchen|\bcook\b/.test(words)) needs.push({ said: /\bkitchenette\b|\b(?:shared|guest|full|equipped) kitchen\b/i });
  // Above about 3,000 metres a hotel with oxygen is a real reason to pick it.
  if ((stop.elevationM ?? 0) >= 3_000) needs.push({ said: /\boxygen\b/i });
  const NOT = /\b(?:no|not|never|without|lacks?|lacking|far|isn'?t|aren'?t|doesn'?t|don'?t)\b[^.;,]{0,28}$/i;
  return [
    ...brief.diet.map((d) => (line: string) => FOOD_TALK.test(line) && saysDiet(line, d)),
    ...needs.map((n) => (line: string) => {
      const m = n.said.exec(line);
      return !!m && !NOT.test(line.slice(0, m.index)) && (!n.about || n.about.test(line));
    })
  ];
};

/** One sentence for each need, in the source's words. `src` is asked only for the sentences that are used. */
const fitsFrom = <L extends { text: string }>(needs: ((line: string) => boolean)[], lines: L[], src: (line: L) => string[]): TripPoint[] => {
  const out: TripPoint[] = [];
  for (const need of needs) {
    // The shortest sentence that says it is the clearest one.
    const line = lines.filter((l) => l.text.length <= 260 && need(l.text)).sort((a, b) => a.text.length - b.text.length)[0];
    const text = line && tidy(line.text);
    if (!line || !text || out.some((p) => p.text === text) || out.length >= 3) continue;
    const keys = src(line);
    if (keys.length) out.push({ text, src: keys });
  }
  return out;
};

// ------------------------------------------------------- hotel services ------

const clock = (iso: string): string => `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
const worth = (score10: number | undefined, count: number | undefined): number => (score10 ?? 5) * Math.log10(10 + (count ?? 0));
const people = (n: number): string => (n === 1 ? '1 adult' : `${n} adults`);

interface Found {
  stays: TripStay[];
  /** False when nobody could be asked. */
  asked: boolean;
  pages: number;
  live: boolean;
  /** How many of them the travel guide gave, with no guest's word. */
  guided?: number;
}

interface Guests { adults: number; childAges?: number[] }
/**
 * Who sleeps in the room the price is asked for. The children count when their ages are known and one room holds them
 * all: a hotel prices a child by its age, and nobody can say who would sleep in which of several rooms.
 */
const guestsOf = (brief: TripBrief): Guests => {
  const ages = agesOf(brief);
  const adults = inRoom(brief);
  return { adults, ...(ages && roomsTaken(brief, `room for ${adults} adults`) === 1 ? { childAges: ages } : {}) };
};
const guestWords = ({ adults, childAges }: Guests): string => `${people(adults)}${childAges ? ` and ${childrenInWords({ children: childAges.length, childAges })}` : ''}`;

const paysFor = (brief: TripBrief, nights: number, taxes: string): string => {
  const guests = guestsOf(brief);
  return [`one room for ${guestWords(guests)}`, nights > 1 ? `average over ${nights} nights` : '', taxes, brief.children && !guests.childAges ? 'children not counted' : ''].filter(Boolean).join(', ');
};

/** Whether the price is all they pay, what the hotel asks for on the spot, and what the service leaves open. */
const feeWords = (p: NonNullable<LiteHotel['price']>): string => {
  const named = (f: LiteFees) => (f.names ? ` (${f.names})` : '');
  const atHotel = [p.fees, ...(p.otherFees ?? [])].flatMap((f) => {
    if (!f) return [];
    return [f.currency === p.currency ? `${f.currency} ${f.amount} of the whole stay is paid at the hotel${named(f)}` : `plus ${f.currency} ${f.amount} for the stay to pay at the hotel${named(f)}`];
  });
  // It is said that the figure is "about", and by which part: it is counted, so the price is never too low.
  const open = (p.unclear ?? []).map((f) => `about, because ${f.currency} ${f.amount} for the stay${named(f)} ${f.currency === p.currency ? 'is counted on top and may already be in the price' : 'may come on top'}`);
  return [p.taxesListed ? (open.length ? '' : 'taxes included') : 'taxes not stated', ...atHotel, ...open].filter(Boolean).join(', ');
};

/** Guests are clearly unhappy with it: a low price does not put it first. Scores are out of 10. */
const POOR = 6.5;
const byWorth = <H extends { price?: number; score?: number; count?: number }>(list: H[], limit: number | undefined, cheap = false): H[] =>
  [...list].sort((a, b) => {
    const over = (h: H) => (limit && h.price && h.price > limit * 1.5 ? 1 : 0) + (h.price ? 0 : 1) + (cheap && (h.score ?? 10) < POOR ? 1 : 0);
    return over(a) - over(b) || (cheap && a.price && b.price ? a.price - b.price : 0) || worth(b.score, b.count) - worth(a.score, a.count);
  });

/** The money the prices are asked for in. */
const moneyOf = (brief: TripBrief): string => brief.budget?.currency ?? brief.origin?.currency ?? 'USD';

const askLiteapi = ({ brief, signal }: TripEnv, stop: TripPlace, at: TripWhen, waitMs: number): Promise<LiteHotel[] | null> =>
  hotelRates(
    { lat: stop.lat, lng: stop.lng, radiusM: NEAR_M, checkin: at.start, checkout: endOf(at), nights: at.nights, ...guestsOf(brief), currency: moneyOf(brief), nationality: brief.origin?.countryCode ?? 'US', limit: 40 },
    { signal, waitMs }
  );
/** What the service said about the price, for its source. */
const liteSaid = (p: NonNullable<LiteHotel['price']>, at: TripWhen, guests: Guests): string =>
  `${p.currency} ${p.total} for ${many(p.nights, 'night')} from ${at.start}, ${guestWords(guests)}${p.room ? `, ${p.room}` : ''}${p.board ? `, ${p.board}` : ''}${[p.fees, ...(p.otherFees ?? [])].map((f) => (f ? `, and ${f.currency} ${f.amount} to pay at the hotel` : '')).join('')}${(p.unclear ?? []).map((f) => `, and ${f.currency} ${f.amount} listed without saying whether it is in the price`).join('')}, checked ${clock(p.checkedAt)}`;
const litePrice = (brief: TripBrief, p: NonNullable<LiteHotel['price']>, at: TripWhen, src: string[]): TripPrice => ({
  low: p.nightly, currency: p.currency, per: 'night', basis: 'live', when: at.start, src,
  covers: `${paysFor(brief, p.nights, feeWords(p))}${p.board ? `, ${p.board.toLowerCase()}` : ''}`
});

const fromLiteapi = async (env: TripEnv, stop: TripPlace, at: TripWhen, wish: Wish, want: number, left: () => number): Promise<Found | null> => {
  const { brief, book, signal } = env;
  const [currency, guests] = [moneyOf(brief), guestsOf(brief)];
  const found = await askLiteapi(env, stop, at, Math.min(12_000, left()));
  if (!found?.length) return found ? { stays: [], asked: true, pages: 0, live: true } : null;
  const limit = wish.night?.currency === currency ? wish.night.amount : undefined;
  const top = byWorth(found.map((h) => ({ h, price: h.price?.nightly, score: h.rating, count: h.reviews })), limit, wish.cheap).slice(0, want + 1).map((x) => x.h);
  const details = await Promise.all(top.map((h) => hotelDetail(h.id, { signal, waitMs: Math.min(6_000, left()) }).catch(() => null)));
  if (signal.aborted) signal.throwIfAborted();
  const needs = needsOf(brief, stop);
  const stays = top.flatMap((h, i): TripStay[] => (details[i]?.closed ? [] : [liteStay(h, details[i])])).slice(0, want);
  return { stays, asked: true, pages: 0, live: true };

  function liteStay(h: LiteHotel, d: LiteDetail | null): TripStay {
    const p = h.price;
    const from = (snippet: string) => book.src({ url: LITEAPI_PAGE, title: `LiteAPI: ${h.name}`, snippet });
    const rating = d?.rating ?? h.rating;
    const count = d?.reviews ?? h.reviews;
    const about = from(
      [
        h.name,
        h.address,
        p ? liteSaid(p, at, guests) : '',
        rating ? `guest score ${rating} of 10${count ? ` from ${count} reviews` : ''}` : ''
      ].filter(Boolean).join('. ')
    );
    const price = p && litePrice(brief, p, at, about);
    const side = (what: 'liked' | 'complaint'): TripPoint[] => {
      const summed = (what === 'liked' ? d?.pros : d?.cons) ?? [];
      const summary = summed.length ? from(`${what === 'liked' ? 'Guests like' : 'Guests complain about'}: ${summed.slice(0, 5).join('; ')}`) : [];
      // One guest's own sentence beside the summary: it says what the summary rounds off.
      const quote = d?.quotes.find((q) => q.side === what);
      return [
        ...summed.slice(0, quote ? 2 : 3).map((t) => ({ text: tidy(t), src: summary })),
        ...(quote ? [{ text: `"${tidy(quote.text)}"${quote.source ? `, a guest on ${quote.source}` : ', a guest'}`, src: from(`${quote.text}${quote.source ? ` (${quote.source}` : ' ('}${quote.date ? `${quote.source ? ', ' : ''}${quote.date}` : ''})`.replace(' ()', '')) }] : [])
      ];
    };
    const site = ownSite({ website: d?.website ?? '' });
    const stay: TripStay = {
      key: `stay-${stop.key}-${slug(h.name)}`, name: h.name, placeKey: stop.key,
      ...(d?.kind || h.stars ? { kind: d?.kind ?? `${h.stars} star hotel` } : {}),
      ...(h.lat !== undefined && h.lng !== undefined ? { lat: h.lat, lng: h.lng } : {}),
      ...(price ? { price } : {}),
      ...(rating ? { rating: { value: rating, outOf: 10, ...(count ? { count } : {}), platform: 'LiteAPI', src: about } } : {}),
      pros: side('liked'), cons: side('complaint'),
      ...(h.photo ? { image: { url: h.photo, alt: h.name, credit: 'Photo: LiteAPI', pageUrl: LITEAPI_PAGE } } : {}),
      links: [...(site ? [site] : []), ...stayLinks(stop, { hotel: h.name, children: brief.children, rooms: roomsOf(brief) })],
      ...withFits(fitsFrom(needs, (d?.facilities ?? []).map((text) => ({ text })), (l) => from(`Facilities at ${h.name}: ${l.text}`))),
      src: about
    };
    packSources(book, [stay, stay.price, stay.rating, ...stay.pros, ...stay.cons, ...(stay.fits ?? [])]);
    return stay;
  }
};
const withFits = (fits: TripPoint[]): Pick<TripStay, 'fits'> => (fits.length ? { fits } : {});

const askGoogle = ({ brief, signal }: TripEnv, stop: TripPlace, at: TripWhen, wish: Wish, waitMs: number) =>
  googleHotels({ query: `${wish.style ? `${wish.style} ` : ''}hotels in ${placeWords(stop)}`, checkin: at.start, checkout: endOf(at), ...guestsOf(brief), currency: moneyOf(brief) }, { signal, waitMs });
type Nightly = NonNullable<SerpHotel['nightly']>;
const googleSaid = (n: Nightly, at: TripWhen, guests: Guests, readAt: string): string => `${n.currency} ${n.amount} a night from ${at.start} for ${many(at.nights, 'night')}, ${guestWords(guests)}${n.seller ? `, from ${n.seller}` : ''}, checked ${readAt}`;
const googlePrice = (brief: TripBrief, n: Nightly, at: TripWhen, src: string[]): TripPrice => ({ low: n.amount, currency: n.currency, per: 'night', basis: 'live', when: at.start, covers: paysFor(brief, 1, n.withTaxes ? 'taxes included' : 'taxes may come on top'), src });

const fromGoogle = async (env: TripEnv, stop: TripPlace, at: TripWhen, wish: Wish, want: number, left: () => number): Promise<Found | null> => {
  const { brief, book } = env;
  const [currency, guests] = [moneyOf(brief), guestsOf(brief)];
  const r = await askGoogle(env, stop, at, wish, Math.min(13_000, left()));
  if (!r) return null;
  const needs = needsOf(brief, stop);
  const limit = wish.night?.currency === currency ? wish.night.amount : undefined;
  const readAt = clock(new Date().toISOString());
  const stay = (h: SerpHotel): TripStay => {
    const from = (snippet: string) => book.src({ url: r.page, title: `Google Hotels: ${h.name}`, snippet });
    const n = h.nightly;
    const about = from([h.name, n ? googleSaid(n, at, guests, readAt) : '', h.rating ? `${h.rating} of 5${h.reviews ? ` from ${h.reviews} reviews` : ''}` : ''].filter(Boolean).join('. '));
    // A theme is a pro or a con only when guests clearly lean one way.
    const leaning = (what: 'positive' | 'negative', share: number): TripPoint[] =>
      h.themes
        .filter((t) => t.positive + t.negative >= 5 && t[what] / (t.positive + t.negative) >= share)
        .sort((a, b) => b[what] - a[what])
        .slice(0, 2)
        .map((t) => ({ text: `${t.name}: ${what === 'positive' ? 'liked' : 'a complaint'} in ${t[what]} of ${t.mentions} mentions`, src: from(`${t.name}: ${t.mentions} mentions, ${t.positive} positive, ${t.negative} negative`) }));
    const site = ownSite({ website: h.website ?? '' });
    const one: TripStay = {
      key: `stay-${stop.key}-${slug(h.name)}`, name: h.name, placeKey: stop.key, ...(h.kind ? { kind: h.kind } : {}),
      ...(h.lat !== undefined && h.lng !== undefined ? { lat: h.lat, lng: h.lng } : {}),
      ...(n ? { price: googlePrice(brief, n, at, about) } : {}),
      ...(h.rating ? { rating: { value: h.rating, outOf: 5, ...(h.reviews ? { count: h.reviews } : {}), platform: 'Google', src: about } } : {}),
      pros: leaning('positive', 0.75), cons: leaning('negative', 0.35),
      links: [...(site ? [site] : []), ...stayLinks(stop, { hotel: h.name, children: brief.children, rooms: roomsOf(brief) })],
      ...withFits(fitsFrom(needs, h.amenities.map((text) => ({ text })), (l) => from(`Amenities at ${h.name}: ${l.text}`))),
      src: about
    };
    packSources(book, [one, one.price, one.rating, ...one.pros, ...one.cons, ...(one.fits ?? [])]);
    return one;
  };
  const top = byWorth(r.hotels.map((h) => ({ h, price: h.nightly?.amount, score: h.rating && h.rating * 2, count: h.reviews })), limit, wish.cheap).slice(0, want);
  return { stays: top.map((x) => stay(x.h)), asked: true, pages: 0, live: true };
};

// ------------------------------------------ the nights they really sleep there ------

/** The days of these services are shared by everybody: the first look of a plan comes before the second of another one. */
const KEPT_FOR_FIRST_LOOKS = { liteapi: 0.15, serpapi: 0.5 } as const;
/** A service seldom answers sooner. */
const LEAST_MS = 2_500;

/** The price of a room for the nights they really sleep there. */
export interface RoomAgain {
  placeKey: string;
  name: string;
  price: TripPrice;
}

/**
 * Rooms are asked for while the flights are still being looked up, so for the nights from the day they leave. Once a
 * flight is known to land a day later, the first of those nights is spent on the way, and the average counts a night
 * nobody sleeps there. This asks the same service once more, for the nights that are left: one question for each stop
 * whose nights changed, none when the service has little of its day left or the plan has no time for it. A hotel it
 * does not name again is not in the answer, and keeps the price it had.
 */
export const roomsForTheirNights = async (env: TripEnv, board: Pick<TripBoardData, 'brief' | 'legs' | 'stays' | 'sources'>, waitMs: number): Promise<RoomAgain[]> => {
  const { brief, when, book } = env;
  const landing = landingOf(board, when.start);
  const lands = landing?.days;
  if (!lands || waitMs < LEAST_MS) return [];
  // Whoever lands before dawn needs the bed of the night before: then nothing has to be asked again.
  const trip = bedWhen({ ...when, lands, ...(landing.early ? { early: true as const } : {}) });
  const urls = new Map(board.sources.map((s) => [s.key, s.url]));
  const each = await Promise.all(brief.stops.map(async (stop): Promise<RoomAgain[]> => {
    const asked = stopWhen(brief, stop.key, { start: when.start, nights: when.nights });
    const at = stopWhen(brief, stop.key, trip);
    if (at.nights < 1 || at.start === asked.start) return [];
    const dated = board.stays.filter((s) => s.placeKey === stop.key && s.price?.basis === 'live' && s.price.per === 'night' && s.price.when === asked.start);
    if (!dated.length) return [];
    const guests = guestsOf(brief);
    const again = (name: string): boolean => dated.some((s) => s.name === name);
    const lite = dated.some((s) => s.price!.src.some((k) => urls.get(k) === LITEAPI_PAGE));
    if (providerRoomToday(lite ? 'liteapi' : 'serpapi') <= KEPT_FOR_FIRST_LOOKS[lite ? 'liteapi' : 'serpapi']) return [];
    if (lite) {
      const hotels = (await askLiteapi(env, stop, at, waitMs)) ?? [];
      return hotels.flatMap((h) => (h.price && again(h.name) ? [{ placeKey: stop.key, name: h.name, price: litePrice(brief, h.price, at, book.src({ url: LITEAPI_PAGE, title: `LiteAPI: ${h.name}`, snippet: `${h.name}. ${liteSaid(h.price, at, guests)}` })) }] : []));
    }
    const r = await askGoogle(env, stop, at, await wishOf(env), waitMs);
    const readAt = clock(new Date().toISOString());
    return (r?.hotels ?? []).flatMap((h) => (h.nightly && again(h.name) ? [{ placeKey: stop.key, name: h.name, price: googlePrice(brief, h.nightly, at, book.src({ url: r!.page, title: `Google Hotels: ${h.name}`, snippet: `${h.name}. ${googleSaid(h.nightly, at, guests, readAt)}` })) }] : []));
  }).map((asking) => asking.catch(() => [])));
  return each.flat();
};

// ------------------------------------------------------- pages and the map ------

const REVIEW_PAGES = /tripadvisor|booking\.com|hotels\.com|expedia|agoda|hostelworld|oyster|telegraph|lonelyplanet|cntraveler|timeout|fodors|frommers|wikivoyage/i;
const KIND: Record<string, string> = { hotel: 'Hotel', hostel: 'Hostel', guest_house: 'Guesthouse', motel: 'Motel', apartment: 'Apartment', chalet: 'Chalet', camp_site: 'Camp site' };
const NOT_CHECKED = 'The map did not answer, so where it stands is not checked.';

/** The hotels some pages name, looked up on the map. Null when the map did not answer. */
const lookUp = async (env: TripEnv, stop: TripPlace, names: string[], ms: number): Promise<OsmPlace[] | null> => {
  const query = namedQuery(stop, LODGING_FILTER, names.map((n) => tellingWords(n, stop.name)), MAP_M);
  return query && ms > 500 ? inTime(osmPlaces(query, { signal: env.signal, waitMs: ms }), ms, null, env.signal) : null;
};

/** What the map says about the door of places another source named. The ones it says are not open come last. */
const withDoors = async (env: TripEnv, stop: TripPlace, stays: TripStay[], ms: number): Promise<TripStay[]> => {
  if (!needsAccess(env.brief) || !stays.length) return stays;
  const map = await lookUp(env, stop, stays.map((s) => s.name), Math.min(9_000, ms));
  if (!map) return stays;
  const told = stays.map((s): TripStay => {
    const place = onMap(s.name, map, stop);
    if (!place || place === 'several') return s;
    const { pro, con } = accessOf(place, env.book);
    return pro || con ? { ...s, pros: pro ? [pro, ...s.pros] : s.pros, cons: con ? [con, ...s.cons] : s.cons, links: [...s.links, osmLink(place.type, place.id)] } : s;
  });
  const shut = (s: TripStay) => Number(shutToThem(env.brief, s));
  return told.sort((a, b) => shut(a) - shut(b));
};

const fromPages = async (env: TripEnv, stop: TripPlace, wish: Wish, want: number, spare: number, left: () => number): Promise<Found> => {
  const { brief, book, signal } = env;
  const plan = readingPlan(townsOf(brief.stops).length);
  const none = { docs: [] as PullDoc[], status: 'error' as const };
  const first = await inTime(
    env.research(`best ${wish.style ? `${wish.style} ` : ''}hotels in ${placeWords(stop)} reviews`, { pages: plan.pages, maxChars: 7_000, skip: NO_REVIEWS }),
    Math.min(11_000, left()), none, signal
  );
  const docs = first.docs.slice(0, plan.pages);
  if (!docs.length) return { stays: [], asked: first.status !== 'error', pages: 0, live: false };
  let named = await inTime(readPlaces(env, docs, stop, 'hotel', plan), Math.min(11_000, left()), [] as Named[], signal);
  const needs = needsOf(brief, stop);
  const rich = (n: Named): number =>
    new Set(n.facts.map((f) => f.kind)).size + Math.min(2, n.docs.length) + (needs.some((need) => n.lines.some((l) => need(l.text))) ? 2 : 0) + (tooDear(n, wish) ? -3 : 0);
  named = named.sort((a, b) => rich(b) - rich(a)).slice(0, want + 4);
  let pages = docs.length;

  // The best ones get a second look when a side is missing: a list of "best hotels" seldom says what is wrong with them.
  const second = named.filter((n) => !factOf(n, 'complaint') || !factOf(n, 'liked')).slice(0, spare);
  const lookAgain = async (): Promise<Named[]> => {
    const found = await Promise.all(
      second.map(async (n) => {
        const r = await env.research(`${n.name} ${stop.name} guest reviews complaints`, { pages: 2, maxChars: 5_000, prefer: REVIEW_PAGES, skip: NO_REVIEWS });
        // Only pages that name it: a search for one hotel also finds its neighbours.
        return r.docs.filter((d) => isOnPage(`${d.title}\n${d.text}`, n.name)).slice(0, 2);
      })
    );
    const own = found.flat().filter((d, i, all) => !docs.some((x) => x.url === d.url) && all.findIndex((x) => x.url === d.url) === i);
    pages += own.length;
    return own.length ? readPlaces(env, own, stop, 'hotel', { perCall: 4, looks: ['opinions'], others: named.map((o) => o.name) }) : [];
  };
  const [onTheMap, more] = await Promise.all([
    named.length ? lookUp(env, stop, named.map((n) => n.name), Math.min(12_000, left())) : null,
    second.length && left() > 7_000 ? inTime(lookAgain(), left(), [] as Named[], signal) : ([] as Named[])
  ]);
  // What a second look says about others is kept only for hotels already on the list.
  named = joinNamed(named, more, stop.name).slice(0, named.length);

  const rank = new Map(named.map((n) => [n, rich(n)]));
  const stays = named.map((n) => {
    const spot = onTheMap && onMap(n.name, onTheMap, stop);
    const place = spot && spot !== 'several' ? spot : null;
    const price = factOf(n, 'price');
    const rating = bestRating(n);
    const area = factOf(n, 'area');
    const stars = Number(place?.tags.stars);
    const kind = place && KIND[place.tags.tourism];
    const site = place && ownSite(place.tags);
    const door = needsAccess(brief) ? accessOf(place, book) : {};
    const note = place ? undefined : !onTheMap ? NOT_CHECKED : spot === 'several' ? 'The map has several places with this name, so where it stands is not shown.' : 'Named in reviews but not found on the map: check that it is open.';
    const stay: TripStay = {
      key: `stay-${stop.key}-${slug(n.name)}`, name: n.name, placeKey: stop.key,
      ...(area ? { area: area.text } : place?.tags['addr:suburb'] ? { area: place.tags['addr:suburb'] } : {}),
      ...(kind ? { kind: kind === 'Hotel' && stars >= 1 && stars <= 5 ? `${stars} star hotel` : kind } : {}),
      ...(place ? { lat: place.lat, lng: place.lng } : {}),
      ...(price ? { price: { ...price.money, per: 'night' as const, basis: 'reported' as const, ...(price.covers ? { covers: price.covers } : {}), src: price.src } } : {}),
      ...(rating ? { rating } : {}),
      pros: [...(door.pro ? [door.pro] : []), ...pointsOf(n, 'liked', 3)], cons: [...(door.con ? [door.con] : []), ...pointsOf(n, 'complaint', 3)],
      links: [...(site ? [site] : []), ...stayLinks(stop, { hotel: n.name, children: brief.children, rooms: roomsOf(brief) }), ...(place ? [osmLink(place.type, place.id)] : [])],
      ...withFits(fitsFrom(needs, n.lines, (l) => book.src({ url: l.doc.url, title: l.doc.title, snippet: l.text, credit: l.doc.credit }))),
      ...(note ? { note } : {}),
      src: [...n.facts[0].src]
    };
    packSources(book, [stay, area, stay.price, stay.rating, ...stay.pros, ...stay.cons, ...(stay.fits ?? [])]);
    // With many towns the map is credited by its link alone: sources are for what a page says.
    if (place && brief.stops.length <= 2) stay.src = [...new Set([...stay.src, ...book.src(osmSource(place, /^(?:tourism|stars|website|contact:website|addr:)/))])];
    // Found on the map first, then the ones we know most about.
    return { stay, score: (rank.get(n) ?? 0) + (place ? 3 : 0) + (stay.fits?.length ?? 0) - (place?.tags.wheelchair === 'no' && door.con ? 100 : 0) };
  });
  return { stays: stays.sort((a, b) => b.score - a.score).slice(0, want).map((s) => s.stay), asked: true, pages, live: false };
};

// --------------------------------------------------------- the travel guide ------

/** Fewer places than this at a stop, and the guide's list is asked too. */
const TOO_FEW = 3;
const GUIDE_MS = 5_000;
/** A price an editor wrote longer ago than this says nothing about a room today. */
const GUIDE_PRICE_YEARS = 3;
const STYLE_PART: Record<Style, RegExp> = { budget: /budget|hostel|camp/i, 'mid-range': /mid/i, luxury: /splurge|luxur/i };

const fromGuide = async (env: TripEnv, stop: TripPlace, wish: Wish, want: number, left: number): Promise<TripStay[]> => {
  const { brief, book, signal } = env;
  const guide = await inTime(fetchGuide(stop, signal), Math.min(GUIDE_MS, left), null, signal);
  if (!guide) return [];
  const parts = new Map<string, Listing[]>();
  for (const l of guide.listings) {
    if (l.kind !== 'sleep' || !l.name || l.lat === undefined || l.lng === undefined || kmBetween({ lat: l.lat, lng: l.lng }, stop) * 1_000 > MAP_M || /\b(?:permanently )?closed\b/i.test(l.content ?? '')) continue;
    parts.set(l.section, [...(parts.get(l.section) ?? []), l]);
  }
  const fresh = (l: Listing) => l.edited ?? '';
  // One of each price class in turn, what they want first, and in each the ones an editor looked at last.
  const order = [...parts].sort(([a], [b]) => (wish.style ? Number(STYLE_PART[wish.style].test(b)) - Number(STYLE_PART[wish.style].test(a)) : 0)).map(([, l]) => l.sort((a, b) => fresh(b).localeCompare(fresh(a))));
  const priced = `${Number(env.today.slice(0, 4)) - GUIDE_PRICE_YEARS}${env.today.slice(4)}`;
  return inTurns(order).slice(0, want).map((l): TripStay => {
    const src = book.src(guideSource(guide, listingWords(l), l));
    const site = ownSite({ website: l.url ?? '' });
    const says = tidy((l.content ?? '').split(/(?<=[.!?])\s+/)[0] ?? '').replace(/[.!?]+$/, '');
    const money = l.price && fresh(l) >= priced ? pageMoney(l.price, l.price, l.pageUrl, stop) : null;
    return {
      key: `stay-${stop.key}-${slug(l.name)}`, name: l.name, placeKey: stop.key, lat: l.lat, lng: l.lng,
      ...(money ? { price: { ...money, per: 'night' as const, basis: 'reported' as const, covers: 'one room, as the travel guide writes it, taxes not stated', src } } : {}),
      pros: [], cons: [],
      links: [...(site ? [site] : []), ...stayLinks(stop, { hotel: l.name, children: brief.children, rooms: roomsOf(brief) })],
      ...withFits(fitsFrom(needsOf(brief, stop), (l.content ?? '').split(/(?<=[.!?])\s+/).map((text) => ({ text })), () => src)),
      note: `${says && says.length <= 160 ? `The travel guide says: ${says}. ` : 'From the travel guide. '}No guest reviews of it were read.`,
      src
    };
  });
};

/** Far over what the budget leaves for a room. Only told when both are in the same money. */
const tooDear = (n: Named, wish: Wish): boolean => {
  const price = factOf(n, 'price')?.money;
  return !!price && price.currency === wish.night?.currency && price.low > wish.night.amount * 1.5;
};

// ------------------------------------------------------- prices by month ------

const MONTH = /\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/g;

/** The month some words of money belong to: the one said right after them ("$85 in June"), or right before ("June: $85"). */
export const monthOfPrice = (quote: string, words: string): number | null => {
  const i = quote.toLowerCase().indexOf(words.toLowerCase());
  if (i < 0) return null;
  const after = quote.slice(i + words.length);
  const next = [...after.matchAll(MONTH)][0];
  if (next && /^[^\d.;]{0,24}\b(?:in|during|for)\s+$/i.test(after.slice(0, next.index))) return monthsFrom(next[0])[0];
  const last = [...quote.slice(0, i).matchAll(MONTH)].pop();
  if (!last) return null;
  const between = quote.slice(last.index! + last[0].length, i);
  // Another figure or another month in between, and it is no longer clear which belongs to which.
  return /\d/.test(between) || between.length > 48 || /\b(?:to|and|or|until|through)\s*$/i.test(quote.slice(0, last.index!)) ? null : monthsFrom(last[0])[0];
};

const monthPrices = async (env: TripEnv, stop: TripPlace, ms: number): Promise<{ prices: TripMonthPrice[]; asked: boolean }> => {
  const { brief, book, signal } = env;
  if (liteapiIndexReady() && stop.countryCode) {
    const levels = await inTime(cityPriceIndex(stop.countryCode, stop.name, brief.windowFrom, brief.windowTo, { signal, waitMs: ms }), ms, [], signal);
    if (levels.length) {
      const prices = levels.map((l): TripMonthPrice => ({
        month: l.month, what: 'stay', placeKey: stop.key, low: l.low, ...(l.high > l.low ? { high: l.high } : {}), currency: 'USD', per: 'night', basis: 'reported',
        covers: `an average room in ${stop.name}, from the cheapest to the dearest day of the month`,
        src: book.src({ url: LITEAPI_PAGE, title: `LiteAPI price index: ${stop.name}`, snippet: `${stop.name}, ${l.month}: daily average room price USD ${l.low} to ${l.high} over ${l.days} days` })
      }));
      packSources(book, prices);
      return { asked: true, prices };
    }
  }
  const work = (async () => {
    const r = await env.research(`average hotel price per night in ${placeWords(stop)} by month`, { pages: 3, maxChars: 6_000, prefer: /budgetyourtrip|kayak|hotels\.com|momondo|hikersbay|championtraveler/i, skip: NO_REVIEWS });
    const docs = r.docs.filter((d) => isOnPage(`${d.title}\n${d.text}`, stop.name)).slice(0, 3);
    const found = await env.pull(
      {
        what: `What a hotel room in ${stop.name} costs a night on average in each month of the year.`,
        example: { month: 'June', words: 'US$120 a night' },
        rules: ['One item for each month. "month" is the month name as written; "words" is the figure with its currency.', 'Only averages or typical prices for the town as a whole. Not one hotel, not a flight, not a whole season without month names.'],
        copied: ['month', 'words'],
        max: 14,
        keep: (item, doc) => {
          const quote = item.quote ?? '';
          const month = monthOfPrice(quote, item.words ?? '');
          const topic = `${doc.title} ${quote}`;
          if (!month || !monthsFrom(item.month ?? '').includes(month)) return null;
          if (!/\b(?:hotels?|rooms?|accommodation|lodging)\b/i.test(topic) || !/\b(?:per|a|each) night\b|\bnightly\b/i.test(`${topic} ${doc.text}`) || /\b(?:flights?|airfares?)\b/i.test(quote)) return null;
          const money = pageMoney(item.words, quote, doc.url, stop);
          return money ? { month, money, site: siteOf(doc.url) } : null;
        }
      },
      docs
    );
    // Months from one page can be compared with each other; months from two pages cannot. Keep the page with the most.
    const bySite = new Map<string, typeof found>();
    for (const f of found) bySite.set(f.site, [...(bySite.get(f.site) ?? []), f]);
    const best = [...bySite.values()].sort((a, b) => new Set(b.map((x) => x.month)).size - new Set(a.map((x) => x.month)).size)[0] ?? [];
    const seen = new Set<number>();
    const prices = best
      .filter((f) => !seen.has(f.month) && !!seen.add(f.month))
      .map((f): TripMonthPrice => ({ month: String(f.month).padStart(2, '0'), what: 'stay', placeKey: stop.key, ...f.money, per: 'night', basis: 'reported', covers: `an average hotel room in ${stop.name}, taxes not stated`, src: f.src }));
    packSources(book, prices);
    return { prices, asked: r.status !== 'error' };
  })();
  return inTime(work, ms, { prices: [], asked: false }, signal);
};

// ----------------------------------------------------------------- the job ------

const listed = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

const run = async (env: TripEnv): Promise<TripJobResult> => {
  const began = Date.now();
  const left = () => Math.max(0, JOB_MS - SPARE_MS - (Date.now() - began));
  const { brief, when, signal } = env;
  const stops = townsOf(brief.stops);
  if (!stops.length) return nothing('Pick a place to go and places to stay can be looked up.');
  const want = perStop(stops.length);
  const searched = stopsToResearch(stops, MAX_RESEARCHED);
  const longest = [...stops].sort((a, b) => (b.nights ?? 0) - (a.nights ?? 0))[0];
  const wishing = wishOf(env);

  const [each, months] = await Promise.all([
    Promise.all(
      stops.map(async (stop): Promise<Found> => {
        const wish = await wishing;
        const at = nightsAt(brief, when, brief.stops.indexOf(stop));
        let live: Found | null = null;
        for (const [ready, ask] of [[liteapiReady, fromLiteapi], [serpapiReady, fromGoogle]] as const) {
          if (live?.stays.length || !ready() || left() < 3_000) continue;
          try {
            live = await ask(env, stop, at, wish, want, left);
            if (live) live = { ...live, stays: await withDoors(env, stop, live.stays, left() - 500) };
          } catch (err) {
            if (signal.aborted) throw err;
            // The next way of finding out takes over.
          }
        }
        if ((live?.stays.length ?? 0) >= Math.min(3, want)) return live!;
        const read = searched.includes(stop) && left() > 5_000 ? await fromPages(env, stop, wish, want, stops.length === 1 ? 2 : stops.length === 2 ? 1 : 0, left) : { stays: [], asked: false, pages: 0, live: false };
        const add = (known: TripStay[], more: TripStay[]) => [...known, ...more.filter((s) => !known.some((k) => sameName(k.name, s.name, stop.name)))].slice(0, want);
        const known = add(live?.stays ?? [], read.stays);
        const listed = known.length < TOO_FEW && left() > 1_000 ? await fromGuide(env, stop, wish, TOO_FEW, left()) : [];
        const guided = await withDoors(env, stop, listed, left() - 500);
        const stays = add(known, guided).slice(0, Math.max(TOO_FEW, known.length));
        return { stays, asked: read.asked || !!live?.asked, pages: read.pages, live: !!live?.stays.length, guided: stays.length - known.length };
      })
    ),
    monthPrices(env, longest, left())
  ]);

  const stays = inTurns(each.map((f) => f.stays));
  // Two spellings of one hotel must not share a key.
  const keys = new Set<string>();
  for (const s of stays) {
    const base = s.key;
    for (let n = 2; keys.has(s.key); n += 1) s.key = `${base}-${n}`;
    keys.add(s.key);
  }

  const links = (stop: TripPlace) => {
    const from = brief.stops.length > 1 ? dayOfStop(brief, brief.stops.indexOf(stop)) : null;
    const own = stop.nights;
    return stayLinks(stop, { children: brief.children, rooms: roomsOf(brief), ...(from !== null && own ? { from, to: from + own } : {}) });
  };
  const gaps: TripGap[] = stops.flatMap((stop, i): TripGap[] => {
    if (each[i].stays.length) return [];
    const text = !searched.includes(stop) ? `Places to stay in ${stop.name} were not looked up: only the ${MAX_RESEARCHED} longest stops are.` : each[i].asked ? `No page that could be read names a place to stay in ${stop.name} clearly enough to show.` : `Places to stay in ${stop.name} could not be checked just now.`;
    return [{ key: `gap-stays-${stop.key}`, section: 'stays', placeKey: stop.key, text, links: links(stop) }];
  });
  if (stays.length && !stays.some((s) => s.price?.basis === 'live')) {
    gaps.push({
      key: 'gap-stays-prices', section: 'stays',
      text: stays.some((s) => s.price) ? 'Room prices here are ones a page reports, not for your nights. The price for your dates is one click away.' : 'No page gave a room price that can be trusted. The links open prices for your dates.',
      links: links(longest)
    });
  }
  const windowMonths = monthsBetween(brief.windowFrom, brief.windowTo);
  if (windowMonths.length > 1 && !months.prices.length) {
    gaps.push({
      key: 'gap-stays-months', section: 'stays', placeKey: longest.key,
      text: months.asked ? `No source with room prices by month was found for ${longest.name}. Move the dates and open the link to compare.` : 'Room prices by month could not be checked just now.',
      links: links(longest).slice(0, 1)
    });
  }
  if (!stays.length && !months.prices.length) {
    return nothing(each.some((f) => f.asked) ? 'No place to stay was named clearly enough to show.' : 'Places to stay could not be checked just now.', gaps);
  }

  const pages = each.reduce((n, f) => n + f.pages, 0);
  const guided = each.reduce((n, f) => n + (f.guided ?? 0), 0);
  const live = each.filter((f) => f.live).reduce((n, f) => n + f.stays.length - (f.guided ?? 0), 0);
  // Where a hotel service or the guide puts a place is their word: only what the map itself was asked about counts.
  const placed = stays.filter((s) => s.links.some((l) => l.provider === 'OpenStreetMap')).length;
  const thin = stops.filter((_, i) => each[i].stays.length < 3);
  return {
    patch: { stays, monthPrices: months.prices, gaps },
    state: stays.length && !thin.length ? 'ready' : 'partial',
    note: sentence([
      live > 0 && `checked live prices and guest reviews for ${many(live, 'place')}`,
      pages > 0 && `read ${many(pages, 'page')} and kept ${many(stays.length - live - guided, 'place')}`,
      guided > 0 && `took ${many(guided, 'place')} from the travel guide`,
      placed > 0 && `${placed} of ${stays.length} found on the map`,
      months.prices.length > 0 && `room prices for ${many(months.prices.length, 'month')} in ${longest.name}`,
      thin.length > 0 && thin.length < stops.length && `little was found for ${listed(thin.map((s) => s.name))}`
    ])
  };
};

export const staysJob: TripJob = {
  section: 'stays',
  step: 'trip_stays',
  ms: JOB_MS,
  // Dates count only where live prices are asked for; the pages read the same on any day.
  key: (brief, when) =>
    JSON.stringify([
      // Between two stops the links carry the days of each; at one stop they follow the dates of the board by themselves.
      brief.stops.map((s) => [s.key, s.name, s.lat, s.lng, ...(brief.stops.length > 1 ? [s.nights] : [])]),
      liteapiReady() || serpapiReady() ? [when.start, when.nights, brief.origin?.countryCode, brief.origin?.currency] : brief.stops.length > 1 || brief.budget ? [when.nights] : [],
      [brief.windowFrom, brief.windowTo], brief.adults, brief.children ?? 0, agesOf(brief), brief.budget ?? null, brief.diet, brief.dietNote ?? '', brief.interests, brief.mustDo, brief.avoid, brief.prefer ?? []
    ]),
  run
};
