// @vitest-environment node
// What every request of the trip planner's own connectors has in common: it says who asks, it does not wait for ever,
// it stops reading an answer that does not end, and it goes to no host we decided not to use.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetHostPace } from '../hostPace.js';
import { __resetProviderRest } from '../providerRest.js';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetPlaces, findPlaces } from '../../ai/trip/place.js';
import { __resetAdvisories, ukAdvice, usAdvisory } from './advisories.js';
import { __resetFerryhopper, ferries } from './ferryhopper.js';
import { __resetGoogleRoutes, googleDrive, googleTransit } from './googleRoutes.js';
import { __resetHolidays, publicHolidays } from './holidays.js';
import { __resetIgnav, ignavCalendar, ignavFares } from './ignav.js';
import { __resetLiteapi, cityPriceIndex, hotelDetail, hotelRates, hotelsNear } from './liteapi.js';
import { osrmJson, __resetOsrm } from './osrm.js';
import { __resetOverpass, osmPlaces } from './overpass.js';
import { __resetSerpapi, googleHotels } from './serpapi.js';
import { __resetTravelpayouts, seenFares } from './travelpayouts.js';
import { wikiApi } from './wikimedia.js';

const LONDON = { lat: 51.5, lng: -0.12 };
const BATH = { lat: 51.38, lng: -2.36 };
const CALLS: Record<string, () => Promise<unknown>> = {
  'Ignav fares': () => ignavFares({ legs: [{ from: 'LHR', to: 'LIS', date: '2027-05-01' }], adults: 1 }),
  'Ignav calendar': () => ignavCalendar({ from: 'LHR', to: 'LIS', start: '2027-05-01', end: '2027-05-31', adults: 1 }),
  'Google transit': () => googleTransit(LONDON, BATH, new Date('2027-05-01T09:00:00Z')),
  'Google drive': () => googleDrive(LONDON, BATH),
  Ferryhopper: () => ferries({ name: 'Athens', country: 'Greece', countryCode: 'GR' }, { name: 'Santorini', country: 'Greece', countryCode: 'GR' }, '2027-07-15'),
  'LiteAPI rates': () => hotelRates({ ...BATH, radiusM: 5_000, checkin: '2027-05-01', checkout: '2027-05-03', nights: 2, adults: 2, currency: 'EUR', nationality: 'US' }),
  'LiteAPI hotel': () => hotelDetail('lp1'),
  'LiteAPI list': () => hotelsNear(BATH, 5_000, 10),
  'LiteAPI index': () => cityPriceIndex('GB', 'Bath', '2027-05-01', '2027-05-31'),
  SerpApi: () => googleHotels({ query: 'hotels in Bath', checkin: '2027-05-01', checkout: '2027-05-03', adults: 2, currency: 'EUR' }),
  Travelpayouts: () => seenFares({ from: 'LHR', to: 'LIS', depart: '2027-05-01' }),
  OSRM: () => osrmJson('https://routing.openstreetmap.de/routed-car/route/v1/driving/0,51;1,51?overview=false'),
  Overpass: () => osmPlaces('[out:json];node(1);out;'),
  Holidays: () => publicHolidays('GB', [2027]),
  Wikipedia: () => wikiApi('en.wikivoyage.org', { action: 'query', titles: 'Bath' }),
  'UK advice': () => ukAdvice({ code: 'PT', name: 'Portugal' }),
  'US advice': () => usAdvisory({ code: 'PT', name: 'Portugal' }),
  Places: () => findPlaces(['Xyzzyville, Portugal'])
};

let sent: { url: URL; init: RequestInit }[];
let body: () => Response;
beforeEach(() => {
  [__resetHostPace, __resetProviderRest, __resetProviderUsage, __resetPlaces, __resetAdvisories, __resetFerryhopper, __resetGoogleRoutes, __resetHolidays, __resetIgnav, __resetLiteapi, __resetOsrm, __resetOverpass, __resetSerpapi, __resetTravelpayouts].forEach((reset) => reset());
  for (const name of ['IGNAV_API_KEY', 'GOOGLE_MAPS_API_KEY', 'LITEAPI_API_KEY', 'SERPAPI_API_KEY', 'TRAVELPAYOUTS_TOKEN', 'OPEN_METEO_API_KEY']) vi.stubEnv(name, 'test');
  vi.stubEnv('LITEAPI_PRICE_INDEX', 'on');
  vi.stubEnv('NAGER_DATE_SPONSORED', '1');
  sent = [];
  body = () => new Response('{}', { headers: { 'content-type': 'application/json' } });
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit = {}) => {
    sent.push({ url: new URL(String(input)), init });
    return body();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('every request of the trip planner', () => {
  it.each(Object.entries(CALLS))('%s: says who asks and has a limit of time', async (_name, call) => {
    await call().catch(() => undefined);
    expect(sent.length).toBeGreaterThan(0);
    for (const { url, init } of sent) {
      expect(new Headers(init.headers).get('user-agent'), url.host).toMatch(/^DreamStreamComicStudio\/1\.0 \(\+https:\/\//);
      expect(init.signal, url.host).toBeInstanceOf(AbortSignal);
    }
  });

  it.each(Object.entries(CALLS))('%s: stops reading an answer that does not end', async (_name, call) => {
    const MOST = 9_000_000;
    let read = 0;
    let ended = 0;
    const block = new Uint8Array(500_000).fill(32);
    body = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(c) {
            read += block.length;
            // Never reached by a reader with a limit; a reader without one would go on for ever.
            if (read > MOST * 3) {
              ended += 1;
              c.close();
            } else c.enqueue(block);
          }
        }),
        { headers: { 'content-type': 'application/json' } }
      );
    await call().catch(() => undefined);
    expect(sent.length).toBeGreaterThan(0);
    expect(ended).toBe(0);
    expect(read / sent.length).toBeLessThanOrEqual(MOST);
  });

  it('goes to no host we decided not to use', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const files = [here, join(here, '../../ai/trip'), join(here, '../../ai/trip/jobs')].flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => join(dir, f)));
    expect(files.length).toBeGreaterThan(50);
    // As an address that could be asked: a comment may still say why a host is left out.
    for (const file of files) expect(readFileSync(file, 'utf8'), file).not.toMatch(/https?:\/\/(?:overpass-api\.de|[\w-]+\.overpass-api\.de|date\.nager\.at|geocoding-api\.open-meteo\.com)/);
  });
});
