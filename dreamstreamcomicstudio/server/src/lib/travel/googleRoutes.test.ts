import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage, getProviderUsageSnapshot } from '../providerUsage.js';
import { __resetGoogleRoutes, googleDrive, googleTransit, localClock, localMoment, moneyOf, parseDrive, parseTransit, scheduleDay, transitCovered } from './googleRoutes.js';

// Shapes from the published protos of google.maps.routing.v2 (route.proto, transit.proto, fare.proto), as JSON: a
// duration is "1200s", whole money units are text, nanos a number. No route is an empty object. The figures are made up.
const fairfax = { lat: 38.8462, lng: -77.3064 };
const dulles = { lat: 38.9531, lng: -77.4565 };
const ride = (type: string, name: string, over: Record<string, unknown> = {}) => ({
  travelMode: 'TRANSIT',
  staticDuration: '1500s',
  distanceMeters: 19_000,
  transitDetails: {
    stopDetails: { departureStop: { name: 'Vienna', location: { latLng: { latitude: 1, longitude: 2 } } }, arrivalStop: { name: 'Dulles' } },
    headway: '900s',
    transitLine: { agencies: [{ name: 'Example Transit', uri: 'https://transit.example.org/' }], name, vehicle: { name: { text: type }, type } },
    stopCount: 7,
    ...over
  }
});
const walk = { travelMode: 'WALK', staticDuration: '300s' };
const transit = {
  routes: [
    { duration: '3480s', distanceMeters: 27_700, travelAdvisory: { transitFare: { currencyCode: 'USD', units: '4', nanos: 250_000_000 } }, legs: [{ steps: [walk, ride('BUS', 'Route 5'), ride('SUBWAY', 'Silver Line'), walk] }] },
    { duration: '4200s', legs: [{ steps: [ride('GONDOLA_LIFT', 'Sky cabin')] }] },
    { duration: '5400s', legs: [{ steps: [walk] }] }
  ]
};
const drive = {
  routes: [{ distanceMeters: 27_700, duration: '1800s', legs: [{ startLocation: { latLng: { latitude: 38.8463, longitude: -77.3065 } }, endLocation: { latLng: { latitude: 38.953, longitude: -77.4566 } } }] }]
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('when a timetable is read', () => {
  it('uses the day itself inside the window', () => {
    expect(scheduleDay('2027-03-01', '2026-12-30')).toEqual({ day: '2027-03-01', exact: true });
  });
  it('uses the last same weekday inside the window for a later day', () => {
    const { day, exact } = scheduleDay('2027-07-15', '2026-12-30');
    expect(exact).toBe(false);
    expect(new Date(`${day}T12:00:00Z`).getUTCDay()).toBe(new Date('2027-07-15T12:00:00Z').getUTCDay());
    expect(day <= '2027-04-07' && day > '2027-03-31').toBe(true);
  });
  it('uses the next same weekday for a day that has passed', () => {
    expect(scheduleDay('2026-12-20', '2026-12-30')).toEqual({ day: '2027-01-03', exact: false });
  });
  it('finds nine in the morning at the place', () => {
    expect(localMoment('2027-01-12', 9, 'America/New_York', -77).toISOString()).toBe('2027-01-12T14:00:00.000Z');
    expect(localMoment('2027-07-12', 9, 'Europe/Lisbon', -9).toISOString()).toBe('2027-07-12T08:00:00.000Z');
    expect(localMoment('2027-01-12', 9, undefined, -77).toISOString()).toBe('2027-01-12T14:00:00.000Z');
  });
  it('finds the minute they land, and tells a moment by the clocks there', () => {
    const landed = localMoment('2027-07-12', 23, 'Europe/Lisbon', -9, 40);
    expect(landed.toISOString()).toBe('2027-07-12T22:40:00.000Z');
    expect(localClock(landed.toISOString(), 'Europe/Lisbon')).toBe('2027-07-12T23:40');
    expect(localClock('2027-07-12T23:12:00Z', 'Europe/Lisbon')).toBe('2027-07-13T00:12');
    expect(localClock('2027-07-12T23:12:00Z', undefined)).toBeUndefined();
    expect(localClock('soon', 'Europe/Lisbon')).toBeUndefined();
  });
});

describe('reading Google answers', () => {
  it('reads rides with their operator, line and fare, and leaves out what it cannot name', () => {
    expect(parseTransit(transit)).toEqual([
      {
        minutes: 58, km: 27.7, fare: { amount: 4.25, currency: 'USD' },
        rides: [
          { mode: 'bus', minutes: 25, line: 'Route 5', agency: 'Example Transit', agencyUrl: 'https://transit.example.org/', from: 'Vienna', to: 'Dulles', everyMinutes: 15 },
          { mode: 'metro', minutes: 25, line: 'Silver Line', agency: 'Example Transit', agencyUrl: 'https://transit.example.org/', from: 'Vienna', to: 'Dulles', everyMinutes: 15 }
        ]
      }
    ]);
  });
  it('says when the first ride leaves, and nothing when that is no moment', () => {
    const at = (departureTime: unknown) => parseTransit({ routes: [{ duration: '2400s', legs: [{ steps: [walk, ride('SUBWAY', 'Red Line', { stopDetails: { departureStop: { name: 'Airport' }, departureTime } }), ride('BUS', 'Route 5')] }] }] })[0].leaves;
    expect(at('2027-07-12T23:12:00Z')).toBe('2027-07-12T23:12:00Z');
    expect(at('later')).toBeUndefined();
    expect(at(undefined)).toBeUndefined();
  });
  it('keeps no coordinates: they may not be drawn on another map', () => {
    expect(JSON.stringify(parseTransit(transit))).not.toMatch(/lat|lng|location/i);
  });
  it('has no fare when Google does not know one', () => {
    expect(moneyOf(undefined)).toBeUndefined();
    expect(moneyOf({ currencyCode: 'USD' })).toBeUndefined();
    expect(parseTransit({})).toEqual([]);
  });
  it('refuses a drive that ends far from the place', () => {
    expect(parseDrive(drive, fairfax, dulles)).toEqual({ minutes: 30, km: 27.7, offKm: 0 });
    expect(parseDrive(drive, fairfax, { lat: 38.9, lng: -77.3 })).toBeNull();
    expect(parseDrive({}, fairfax, dulles)).toBeNull();
  });
  it('knows there is no public transport inside Japan to ask for', () => {
    expect(transitCovered('JP', 'jp')).toBe(false);
    expect(transitCovered('JP', 'KR')).toBe(true);
    expect(transitCovered()).toBe(true);
  });
});

describe('asking Google', () => {
  const net = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const at = new Date('2027-01-12T14:00:00Z');
  beforeEach(() => {
    __resetGoogleRoutes();
    __resetProviderUsage();
    net.mockReset();
    vi.stubGlobal('fetch', net);
    vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-key');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('asks nobody without a key', async () => {
    vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
    expect(await googleTransit(fairfax, dulles, at)).toBeNull();
    expect(await googleDrive(fairfax, dulles)).toBeNull();
    expect(net).not.toHaveBeenCalled();
  });
  it('sends the key in a header, a field mask and the moment, once for the same question', async () => {
    net.mockImplementation(async () => json(transit));
    const [a, b] = await Promise.all([googleTransit(fairfax, dulles, at), googleTransit(fairfax, dulles, at)]);
    expect(a).toEqual(b);
    expect(net).toHaveBeenCalledTimes(1);
    const [url, init] = net.mock.calls[0];
    expect(url).toBe('https://routes.googleapis.com/directions/v2:computeRoutes');
    const headers = init.headers as Record<string, string>;
    expect(headers['X-Goog-Api-Key']).toBe('test-key');
    expect(headers['X-Goog-FieldMask']).toContain('routes.legs.steps.transitDetails');
    expect(JSON.parse(String(init.body))).toMatchObject({ travelMode: 'TRANSIT', departureTime: '2027-01-12T14:00:00.000Z', origin: { location: { latLng: { latitude: 38.8462 } } } });
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'google-routes')?.todayCalls).toBe(1);
  });
  it('tells "no way" from "could not ask"', async () => {
    net.mockImplementationOnce(async () => json({}));
    expect(await googleTransit(fairfax, dulles, at)).toEqual([]);
    net.mockImplementation(async () => json({ error: { code: 403 } }, 403));
    expect(await googleTransit(dulles, fairfax, at)).toBeNull();
    expect(await googleDrive(dulles, fairfax)).toBeNull();
  });
});
