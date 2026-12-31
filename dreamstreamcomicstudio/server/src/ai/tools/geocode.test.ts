// @vitest-environment node
// Shape: Nominatim /search with format=jsonv2 and addressdetails=1 (nominatim.org/release-docs/latest/api/Output).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { findCity } from '../../lib/geo/cities.js';
import { findPlaces as findTripPlaces, __resetPlaces } from '../trip/place.js';
import { __resetGeocode, locate } from './geocode.js';

const row = (name: string, cc: string, lat: number, lon: number, more: object = {}) => ({
  lat: String(lat), lon: String(lon), name, display_name: `${name}, Some Shire, ${cc.toUpperCase()}`, address: { country_code: cc, state: 'Oregon' }, addresstype: 'town', ...more
});
let known: Record<string, object>;
let down: boolean;
const sent: { url: URL; at: number }[] = [];
const osm = vi.fn(async (input: string | URL) => {
  const url = new URL(String(input));
  sent.push({ url, at: Date.now() });
  if (down) return new Response('busy', { status: 500 });
  const hit = known[url.searchParams.get('q') ?? ''];
  return new Response(JSON.stringify(hit ? [hit] : []), { status: 200 });
});

beforeEach(() => {
  known = { 'Tidewater Mill': row('Tidewater Mill', 'us', 44.6, -123.1), Norway: row('Norway', 'no', 61, 8, { addresstype: 'country' }) };
  down = false;
  sent.length = 0;
  osm.mockClear();
  __resetGeocode();
  __resetPlaces();
  __resetProviderUsage();
  vi.stubGlobal('fetch', osm);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('locate', () => {
  it('says which of the three it was: found, no such place, or nobody could be asked', async () => {
    expect(await locate('Tidewater Mill')).toMatchObject({ status: 'found', spot: { label: 'Tidewater Mill, Oregon, United States', countryCode: 'US', tz: 'America/Los_Angeles' } });
    expect(await locate('Nowhere at all')).toEqual({ status: 'none' });
    down = true;
    expect(await locate('Another mill')).toEqual({ status: 'down', reason: 'an error on its side (500)' });
    // A miss is not remembered as an answer.
    down = false;
    known['Another mill'] = row('Another mill', 'us', 44, -123);
    expect((await locate('Another mill')).status).toBe('found');
  });

  it('knows a city written with its country without asking, and any well-known city while the service is away', async () => {
    expect(await locate('Lyon, France')).toMatchObject({ status: 'found', spot: { label: 'Lyon, France', tz: 'Europe/Paris' }, source: { title: expect.stringContaining('GeoNames') } });
    expect(await locate('Portland, OR')).toMatchObject({ status: 'found', spot: { label: 'Portland, OR, United States' } });
    expect(osm).not.toHaveBeenCalled();
    down = true;
    expect(await locate('Tokyo')).toMatchObject({ status: 'found', spot: { countryCode: 'JP' } });
    // Two large cities of that name: no guess.
    expect((await locate('Valencia')).status).toBe('down');
  });

  it('takes coordinates as they are and marks a whole country', async () => {
    expect(await locate('48.8584, 2.2945')).toMatchObject({ status: 'found', spot: { lat: 48.8584, lng: 2.2945, tz: 'Europe/Paris' } });
    expect(await locate('Norway')).toMatchObject({ spot: { isCountry: true } });
  });

  it("one person's stop does not end the look-up for another", async () => {
    const stop = new AbortController();
    const first = locate('Tidewater Mill', stop.signal);
    const second = locate('Tidewater Mill');
    stop.abort();
    await expect(first).rejects.toBeDefined();
    expect((await second).status).toBe('found');
    expect(osm).toHaveBeenCalledTimes(1);
  });
});

it('every tool shares one queue: at most one request a second to the map service', async () => {
  vi.useFakeTimers();
  const all = Promise.all([locate('Tidewater Mill'), locate('Nowhere at all'), findTripPlaces(['Quiet Harbour'])]);
  await vi.advanceTimersByTimeAsync(20_000);
  await all;
  const times = sent.filter((s) => s.url.hostname.startsWith('nominatim')).map((s) => s.at);
  expect(times).toHaveLength(3);
  expect(times[1] - times[0]).toBeGreaterThanOrEqual(1_000);
  expect(times[2] - times[1]).toBeGreaterThanOrEqual(1_000);
});

describe('findCity', () => {
  it('reads the state or the country, and does not pick between two cities of like size', () => {
    expect(findCity('Birmingham')?.city.countryCode).toBe('GB');
    expect(findCity('Birmingham, Alabama')).toMatchObject({ exact: true, city: { state: 'AL' } });
    expect(findCity('Valencia')).toBeNull();
    // The name people write, for the one the list has.
    expect(['Frankfurt', 'Ghent', 'Odesa', 'Cebu', 'Ulaanbaatar'].map((n) => findCity(n)?.city.countryCode)).toEqual(['DE', 'BE', 'UA', 'PH', 'MN']);
    expect(findCity('Valencia, Spain')).toMatchObject({ exact: true, city: { countryCode: 'ES' } });
    expect(findCity('Paris, Atlantis')).toBeNull();
    expect(findCity('Cologne, Germany')?.city.name).toBe('Köln');
  });
});
