// A small invented world for travellers.test.ts: every service the trip specialists ask, answered in this process.
//
// The specialists, their connectors, the page reader and the last check are the real ones; only `fetch`, the search and
// the small model are stood in for. Shapes are the documented ones (see the connector tests in lib/travel). Every
// hotel, kitchen, page, fare and figure here is made up.

import { vi } from 'vitest';
import { addDays } from '../../../../shared/trip/when.js';
import { __resetAdvisories } from '../../lib/travel/advisories.js';
import { __resetFerryhopper } from '../../lib/travel/ferryhopper.js';
import { __resetGoogleRoutes } from '../../lib/travel/googleRoutes.js';
import { __resetHolidays } from '../../lib/travel/holidays.js';
import { __resetIgnav } from '../../lib/travel/ignav.js';
import { __resetLiteapi } from '../../lib/travel/liteapi.js';
import { __resetPastWeather } from '../../lib/travel/nasaPower.js';
import { __resetOsrm } from '../../lib/travel/osrm.js';
import { __resetOverpass } from '../../lib/travel/overpass.js';
import { __resetPractical } from '../../lib/travel/practical.js';
import { __resetSerpapi } from '../../lib/travel/serpapi.js';
import { __resetTravelpayouts } from '../../lib/travel/travelpayouts.js';
import { __resetWikimedia } from '../../lib/travel/wikimedia.js';
import { __resetPictures } from '../../lib/travel/wikimediaPhotos.js';
import { __resetGuides } from '../../lib/travel/wikivoyage.js';
import { __resetHostPace } from '../../lib/hostPace.js';
import { __resetProviderRest } from '../../lib/providerRest.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetFxCache } from '../tools/fx.js';
import { __resetGdeltQueue } from '../tools/gdelt.js';
import { __resetTrips, type EngineTools } from './engine.js';
import { placeAt, type FoundPlace } from './place.js';

export interface WorldPlace {
  name: string;
  lat: number;
  lng: number;
  cc: string;
}
export interface WorldPage {
  url: string;
  title: string;
  /** Which searches find it. */
  for: RegExp;
  text: string;
  /** What the small model copies out of it, as pull.ts asks for it (without the page number). */
  items?: Record<string, string>[];
}
export interface WorldHotel {
  id: string;
  name: string;
  at: { lat: number; lng: number };
  /** For the room asked for, a night: always the same, or by the day of arrival. */
  nightly: number | ((checkin: string) => number);
  currency: string;
  stars?: number;
  rating?: number;
  pros?: string[];
  cons?: string[];
  facilities?: string[];
}
export interface World {
  places: WorldPlace[];
  pages?: WorldPage[];
  hotels?: WorldHotel[];
  /** What stands on the map around a town. */
  map?: { type: string; id: number; lat: number; lon: number; tags: Record<string, string> }[];
  /** Guides by the title of the town. */
  guides?: Record<string, { lat: number; lng: number; text: string }>;
  /** A fare for everybody, for one ask. Null: nothing is sold. */
  fare?: (ask: FareAskSeen) => { total: number; currency: string; legs: Segment[][] }[] | null;
  /** The cheapest price of one day for the adults asked for. */
  dayFare?: (day: string, ask: Record<string, unknown>) => number | null;
  dayFareCurrency?: string;
  /** Units of the second money for one of the first. */
  rates?: Record<string, number>;
  /** Mean high of a month in Celsius (1 to 12), and the share of wet days. */
  weather?: (month: number, lat: number) => { high: number; low: number; wet: number };
  advice?: Record<string, { name: string; parts: { slug: string; title: string; body: string }[] }>;
  /** Hosts that say nothing (503), and hosts that take their time. */
  down?: RegExp;
  slow?: { host: RegExp; ms: number };
  /** Between any two points, on the road. */
  transit?: (from: { lat: number; lng: number }, to: { lat: number; lng: number }) => unknown;
}
export interface FareAskSeen {
  path: string;
  origin?: string;
  destination?: string;
  departure_date?: string;
  return_date?: string;
  legs?: { origin: string; destination: string; departure_date: string }[];
  adults: number;
  children?: number;
}
export interface Segment {
  carrier: string;
  code: string;
  number: string;
  from: string;
  departs: string;
  to: string;
  arrives: string;
  minutes: number;
}

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

const legOut = (segments: Segment[]) => ({
  carrier: segments[0].carrier, duration_minutes: segments.reduce((n, s) => n + s.minutes, 0),
  segments: segments.map((s) => ({
    marketing_carrier_code: s.code, flight_number: s.number, operating_carrier_name: s.carrier, departure_airport: s.from, arrival_airport: s.to,
    departure_time_local: `${s.departs}:00`, arrival_time_local: `${s.arrives}:00`
  }))
});

const roadKm = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number => {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(h)) * 1.25;
};

/** Twenty years of days, as NASA sends them. */
const powerBody = (url: URL, weather: NonNullable<World['weather']>): unknown => {
  const lat = Number(url.searchParams.get('latitude'));
  const day = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  const [high, low, rain]: Record<string, number>[] = [{}, {}, {}];
  let i = 0;
  for (let d = day(url.searchParams.get('start')!); d <= day(url.searchParams.get('end')!); d = addDays(d, 1), i += 1) {
    const k = d.replace(/-/g, '');
    const w = weather(Number(d.slice(5, 7)), lat);
    high[k] = w.high + (i % 5) - 2;
    low[k] = w.low + (i % 5) - 2;
    rain[k] = (i * 7) % 100 < w.wet * 100 ? 6 : 0;
  }
  return {
    type: 'Feature', geometry: { type: 'Point', coordinates: [Number(url.searchParams.get('longitude')), lat, 20] }, header: { fill_value: -999, sources: ['MERRA2'] },
    parameters: { T2M_MAX: { units: 'C' }, T2M_MIN: { units: 'C' }, PRECTOTCORR: { units: 'mm/day' } }, properties: { parameter: { T2M_MAX: high, T2M_MIN: low, PRECTOTCORR: rain } }
  };
};

/** Everything sent out, for a test that asks who was told what. */
export const sent: { url: URL; body: string }[] = [];

const answer = async (world: World, url: URL, init?: RequestInit): Promise<Response> => {
  const { host, pathname, searchParams: q } = url;
  const body = String(init?.body ?? '');
  const has = (cond: unknown, make: () => unknown): Response => (cond ? json(make()) : json({ error: 'nothing here' }, 503));

  if (host === 'ignav.com') {
    const ask = JSON.parse(body) as Record<string, unknown>;
    if (pathname.endsWith('/cheapest-dates')) {
      const range = ask.departure_date_range as { start: string; end: string };
      const dates: unknown[] = [];
      for (let d = range.start; d <= range.end; d = addDays(d, 1)) {
        const amount = world.dayFare?.(d, ask);
        dates.push(amount ? { status: 'priced', departure_date: d, ...(ask.stay_days ? { return_date: addDays(d, Number(ask.stay_days)) } : {}), price: { amount, currency: world.dayFareCurrency ?? 'USD', status: 'unverified' } } : { status: 'no_price', departure_date: d });
      }
      return has(world.dayFare, () => ({ dates, observed_at: new Date().toISOString() }));
    }
    const found = world.fare?.({ path: pathname.split('/').pop()!, ...ask } as unknown as FareAskSeen);
    return has(world.fare, () => ({
      observed_at: new Date().toISOString(),
      itineraries: (found ?? []).map((f) => ({ price: { amount: f.total, currency: f.currency, status: 'verified' }, legs: f.legs.map(legOut), bags: { carry_on: 1, checked: 1 } }))
    }));
  }
  if (host === 'api.liteapi.travel') {
    const hotels = world.hotels ?? [];
    if (pathname.endsWith('/hotels/rates')) {
      const ask = JSON.parse(body) as { checkin: string; checkout: string; currency?: string; latitude?: number; longitude?: number; occupancies?: { adults: number }[] };
      const nights = Math.max(1, Math.round((Date.parse(ask.checkout) - Date.parse(ask.checkin)) / 86_400_000));
      const near = hotels.filter((h) => ask.latitude === undefined || roadKm(h.at, { lat: ask.latitude, lng: ask.longitude! }) < 60);
      return has(world.hotels, () => ({
        data: near.map((h) => {
          const amount = (typeof h.nightly === 'number' ? h.nightly : h.nightly(ask.checkin)) * nights;
          return { hotelId: h.id, roomTypes: [{ rates: [{ name: 'Double room', boardName: 'Room Only', retailRate: { total: [{ amount: amount * 0.8, currency: h.currency }], suggestedSellingPrice: [{ amount, currency: h.currency, source: 'booking.com' }] } }] }] };
        }),
        hotels: near.map((h) => ({ id: h.id, name: h.name, rating: h.rating ?? 8.4, reviewCount: 640, stars: h.stars ?? 3, latitude: h.at.lat, longitude: h.at.lng, address: 'Example street 1' }))
      }));
    }
    const one = hotels.find((h) => h.id === q.get('hotelId'));
    if (pathname.endsWith('/data/hotel') && one) return json({ data: { id: one.id, name: one.name, hotelType: 'Hotels', starRating: one.stars ?? 3, rating: one.rating ?? 8.4, reviewCount: 640, location: { latitude: one.at.lat, longitude: one.at.lng }, hotelFacilities: one.facilities ?? [], sentiment_analysis: { pros: one.pros ?? [], cons: one.cons ?? [], categories: [] } } });
    if (pathname.endsWith('/data/reviews') && one) return json({ data: [] });
    return json({ error: 'nothing here' }, 404);
  }
  if (host === 'routes.googleapis.com') {
    const ask = JSON.parse(body) as { travelMode: string; origin: { location: { latLng: { latitude: number; longitude: number } } }; destination: { location: { latLng: { latitude: number; longitude: number } } } };
    const [a, b] = [ask.origin, ask.destination].map((p) => ({ lat: p.location.latLng.latitude, lng: p.location.latLng.longitude }));
    if (ask.travelMode === 'TRANSIT') return json(world.transit?.(a, b) ?? {});
    const km = roadKm(a, b);
    return json({ routes: [{ distanceMeters: km * 1_000, duration: `${Math.round(km * 48)}s`, legs: [{ startLocation: { latLng: { latitude: a.lat, longitude: a.lng } }, endLocation: { latLng: { latitude: b.lat, longitude: b.lng } } }] }] });
  }
  if (host === 'routing.openstreetmap.de') {
    const points = pathname.split('/').pop()!.split(';').map((s) => ({ lng: Number(s.split(',')[0]), lat: Number(s.split(',')[1]) }));
    const spots = points.map((p) => ({ hint: '', name: '', location: [p.lng, p.lat] }));
    const [kms, pace] = [points.map((a) => points.map((b) => roadKm(a, b))), /foot/.test(pathname) ? 720 : /bike/.test(pathname) ? 240 : 60];
    if (pathname.includes('/table/')) return json({ code: 'Ok', durations: kms.map((r) => r.map((km) => km * pace)), distances: kms.map((r) => r.map((km) => km * 1_000)), sources: spots, destinations: spots });
    return json({ code: 'Ok', routes: [{ distance: kms[0][1] * 1_000, duration: kms[0][1] * pace, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lng, p.lat]) }, legs: [{ steps: [] }] }], waypoints: spots });
  }
  if (/overpass/.test(host)) {
    const around = /around:\s*(\d+),\s*(-?[\d.]+),\s*(-?[\d.]+)/.exec(decodeURIComponent(body.replace(/\+/g, ' ')));
    const [, r, lat, lng] = around ?? [];
    const near = (world.map ?? []).filter((e) => !around || roadKm({ lat: e.lat, lng: e.lon }, { lat: Number(lat), lng: Number(lng) }) <= (Number(r) / 1_000) * 1.3);
    // The question names the tags it wants: a question for hotels is not answered with kitchens.
    const query = decodeURIComponent(body);
    return has(world.map, () => ({ elements: near.filter((e) => (['tourism', 'amenity', 'historic', 'leisure', 'railway'] as const).some((k) => e.tags[k] && query.includes(e.tags[k])) || (e.tags.wheelchair && query.includes('["wheelchair"]'))) }));
  }
  if (host === 'en.wikivoyage.org') {
    const titles = (q.get('titles') ?? '').split('|').filter(Boolean);
    return json({ query: { pages: titles.map((title, i) => {
      const g = world.guides?.[title];
      return g ? { pageid: i + 1, ns: 0, title, coordinates: [{ lat: g.lat, lon: g.lng }], revisions: [{ timestamp: '2026-10-01T00:00:00Z', slots: { main: { contentmodel: 'wikitext', content: g.text } } }] } : { title, missing: true };
    }) } });
  }
  if (host === 'api.frankfurter.dev') {
    const base = q.get('base') ?? q.get('from') ?? 'EUR';
    const wanted = (q.get('quotes') ?? q.get('symbols') ?? q.get('to') ?? '').split(',').filter(Boolean);
    const per = world.rates ?? {};
    const rows = wanted.filter((c) => per[c] && per[base]).map((quote) => ({ date: '2026-12-29', base, quote, rate: Math.round((per[quote] / per[base]) * 1e6) / 1e6 }));
    return has(world.rates, () => (pathname.startsWith('/v2') ? rows : { base, date: '2026-12-29', rates: Object.fromEntries(rows.map((x) => [x.quote, x.rate])) }));
  }
  if (host === 'power.larc.nasa.gov') return has(world.weather, () => powerBody(url, world.weather!));
  if (host === 'www.gov.uk') {
    const one = world.advice?.[pathname.split('/').pop()!];
    if (one) {
      const slug = pathname.split('/').pop()!;
      return json({ base_path: `/foreign-travel-advice/${slug}`, title: `${one.name} travel advice`, public_updated_at: '2026-11-03T10:00:00.000+00:00', withdrawn_notice: {}, schema_name: 'travel_advice', details: { country: { slug, name: one.name }, updated_at: '2026-11-04T09:00:00Z', reviewed_at: '2026-11-03T10:00:00Z', alert_status: [], parts: one.parts } });
    }
    const named = Object.entries(world.advice ?? {}).map(([slug, a]) => ({ slug, name: a.name }));
    const filler = Array.from({ length: 220 }, (_, i) => ({ slug: `land-${i}`, name: `Land ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}` }));
    return has(world.advice && pathname.endsWith('/foreign-travel-advice'), () => ({ links: { children: [...named, ...filler].map(({ slug, name }) => ({ base_path: `/foreign-travel-advice/${slug}`, title: `${name} travel advice`, details: { country: { slug, name, synonyms: [] } } })) } }));
  }
  if (host === 'api.gdeltproject.org') return json({ articles: [] });
  if (host === 'news.google.com') return new Response('<rss version="2.0"><channel></channel></rss>', { headers: { 'content-type': 'application/rss+xml' } });
  return json({ error: 'nobody here' }, 503);
};

/**
 * Waits for a run whose clock is faked (vi.useFakeTimers): half a minute of slow sources passes in a moment, and in the
 * same order as it would.
 */
export const hurry = async <T>(work: Promise<T>): Promise<T> => {
  let done = false;
  const end = () => { done = true; };
  work.then(end, end);
  while (!done) {
    await vi.advanceTimersByTimeAsync(40);
    await new Promise((resolve) => setImmediate(resolve));
  }
  return work;
};

/** Puts the world in the place of every service. Undone by vi.unstubAllGlobals and vi.unstubAllEnvs. */
export const enter = (world: World): EngineTools => {
  [__resetTrips, __resetHostPace, __resetProviderRest, __resetProviderUsage, __resetGdeltQueue, __resetFerryhopper, __resetHolidays, __resetPictures, __resetSerpapi, __resetTravelpayouts, __resetFxCache, __resetIgnav, __resetLiteapi, __resetGoogleRoutes, __resetOsrm, __resetOverpass, __resetPastWeather, __resetPractical, __resetWikimedia, __resetGuides, __resetAdvisories].forEach((reset) => reset());
  sent.length = 0;
  if (world.fare || world.dayFare) vi.stubEnv('IGNAV_API_KEY', 'test');
  if (world.hotels) vi.stubEnv('LITEAPI_API_KEY', 'test');
  if (world.transit) vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test');
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    sent.push({ url, body: String(init?.body ?? '') });
    if (world.down?.test(url.host)) return json({ error: 'down' }, 503);
    if (world.slow?.host.test(url.host)) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, world.slow!.ms);
        init?.signal?.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(init.signal!.reason);
        }, { once: true });
      });
    }
    return answer(world, url, init);
  });
  return {
    find: async (texts) => texts.map((text): FoundPlace[] => {
      const name = text.split(',')[0].trim().toLowerCase();
      const hit = world.places.find((p) => p.name.toLowerCase() === name);
      return [hit ? { text, place: placeAt({ name: hit.name, lat: hit.lat, lng: hit.lng, countryCode: hit.cc }) } : { text, why: 'unknown' }];
    }),
    search: (async (query: string) => {
      const results = (world.pages ?? []).filter((p) => p.for.test(query)).map((p) => ({ url: p.url, title: p.title, snippet: p.text.slice(0, 160) }));
      return { results, provider: 'test', status: results.length ? 'ok' : 'empty' };
    }) as never,
    readPage: (async (url: string) => (world.pages ?? []).find((p) => p.url === url)?.text ?? null) as never
  };
};

/** The small model of the tests: it copies what the pages of this world hold, and only the kind of thing it is asked for. */
export const copyist = (world: World) => async (system: string, user: string): Promise<string | null> => {
  if (!/You copy facts out of web pages/.test(system)) return null;
  const example = Object.keys(JSON.parse(/Example item: (\{.*?\})\n/.exec(user)?.[1] ?? '{}')).filter((k) => k !== 'page' && k !== 'quote');
  const items = [...user.matchAll(/<page number="(\d+)" title=("(?:[^"\\]|\\.)*")/g)].flatMap(([, page, title]) => {
    const found = (world.pages ?? []).find((p) => p.title.slice(0, 120) === JSON.parse(title));
    return (found?.items ?? []).filter((i) => example.includes('place') === 'place' in i && Object.keys(i).filter((k) => k !== 'quote').every((k) => example.includes(k))).map((i) => ({ page: Number(page), ...i }));
  });
  return JSON.stringify({ items });
};
