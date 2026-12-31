import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetOsrm, cutLine, MAX_LINE_POINTS, osrmUrl, parseRoute, parseTable, roadLines, roadTimes, thinLine, type RoadLine } from './osrm.js';

// Shapes from the OSRM HTTP API documentation (route and table services): metres, seconds, [lng, lat], and null in a
// table where there is no road between two points. The figures are made up.
const fairfax = { lat: 38.8462, lng: -77.3064 };
const dulles = { lat: 38.9531, lng: -77.4565 };
const cusco = { lat: -13.5167, lng: -71.9786 };
const pueblo = { lat: -13.1547, lng: -72.5254 };

const routeAnswer = (a = fairfax, b = dulles) => ({
  code: 'Ok',
  routes: [{ distance: 27_712.4, duration: 1_803.2, legs: [{ summary: '', steps: [] }] }],
  waypoints: [{ hint: 'x', name: '', location: [a.lng, a.lat] }, { hint: 'y', name: '', location: [b.lng, b.lat] }]
});
const spots = (points: { lat: number; lng: number }[]) => points.map((p) => ({ hint: '', name: '', location: [p.lng, p.lat] }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const net = vi.fn<(url: string) => Promise<Response>>();
beforeEach(() => {
  __resetOsrm();
  __resetProviderUsage();
  net.mockReset();
  vi.stubGlobal('fetch', net);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('reading OSRM answers', () => {
  it('gives minutes and kilometres', () => {
    expect(parseRoute(routeAnswer() as never, fairfax, dulles)).toEqual({ minutes: 30, km: 27.7, offKm: 0 });
  });
  it('refuses a route that ends far from the place, as on the way to Machu Picchu', () => {
    // The nearest connected road is at the hydroelectric station, some 9 km from the village.
    const road = { lat: -13.173, lng: -72.608 };
    expect(parseRoute(routeAnswer(cusco, road) as never, cusco, pueblo)).toBeNull();
  });
  it('refuses a route whose ends it does not know', () => {
    expect(parseRoute({ ...routeAnswer(), waypoints: undefined } as never, fairfax, dulles)).toBeNull();
    expect(parseRoute({ code: 'NoRoute' }, fairfax, dulles)).toBeNull();
  });
  it('reads one pair out of a table, and null where there is no road', () => {
    const points = [fairfax, dulles, cusco];
    const table = {
      code: 'Ok',
      durations: [[0, 1_800, null], [1_810, 0, null], [null, null, 0]],
      distances: [[0, 27_700, null], [27_900, 0, null], [null, null, 0]],
      sources: spots(points), destinations: spots(points)
    } as never;
    expect(parseTable(table, points, 0, 1)).toEqual({ minutes: 30, km: 27.7, offKm: 0 });
    expect(parseTable(table, points, 0, 2)).toBeNull();
  });
});

describe('roadTimes', () => {
  const four = [fairfax, dulles, { lat: 38.9, lng: -77.04 }, { lat: 39.29, lng: -76.61 }];
  const pairs = [[four[0], four[1]], [four[1], four[2]], [four[2], four[3]]] as [typeof fairfax, typeof fairfax][];
  const tableOf = (n: number) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 0 : 600 * (i + j))));

  it('asks many pairs in one table request and remembers them', async () => {
    net.mockImplementation(async () => json({ code: 'Ok', durations: tableOf(4), distances: tableOf(4), sources: spots(four), destinations: spots(four) }));
    const times = await roadTimes('drive', pairs);
    expect(times.map((t) => t?.minutes)).toEqual([10, 30, 50]);
    expect(net).toHaveBeenCalledTimes(1);
    expect(String(net.mock.calls[0][0])).toContain('https://routing.openstreetmap.de/routed-car/table/v1/driving/-77.3064,38.8462;');
    await roadTimes('drive', pairs);
    expect(net).toHaveBeenCalledTimes(1);
  });
  it('falls back to single routes when the server has no table', async () => {
    vi.stubEnv('OSRM_BASE_URL', 'https://routes.example.org/');
    net.mockImplementation(async (url) => {
      if (url.includes('/table/')) return json({ code: 'NotImplemented' }, 400);
      const [a, b] = /driving\/([^?]+)/.exec(url)![1].split(';').map((p) => p.split(',').map(Number));
      return json(routeAnswer({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] }));
    });
    expect((await roadTimes('walk', pairs)).every((t) => t?.km === 27.7)).toBe(true);
    expect(net.mock.calls.filter(([u]) => u.startsWith('https://routes.example.org/routed-foot/route/'))).toHaveLength(3);
  });
  it('sends the public server no more than one request a second', async () => {
    vi.useFakeTimers();
    net.mockImplementation(async () => json(routeAnswer()));
    const all = Promise.all([roadTimes('drive', [[fairfax, dulles]]), roadTimes('bike', [[fairfax, dulles]]), roadTimes('walk', [[fairfax, dulles]])]);
    await vi.advanceTimersByTimeAsync(0);
    expect(net).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(net).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(net).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(net).toHaveBeenCalledTimes(3);
    await all;
  });
  it('says nothing, and remembers nothing, when the server cannot be reached', async () => {
    net.mockRejectedValue(new Error('down'));
    expect(await roadTimes('drive', [[fairfax, dulles]])).toEqual([null]);
    vi.stubEnv('OSRM_BASE_URL', 'https://routes.example.org');
    net.mockImplementation(async () => json(routeAnswer()));
    expect(await roadTimes('drive', [[fairfax, dulles]])).toEqual([{ minutes: 30, km: 27.7, offKm: 0 }]);
  });
  it('remembers that there is no road, which the service answers as a 400', async () => {
    vi.stubEnv('OSRM_BASE_URL', 'https://routes.example.org');
    net.mockImplementation(async () => json({ code: 'NoRoute', message: 'Impossible route between points' }, 400));
    expect(await roadTimes('drive', [[cusco, pueblo]])).toEqual([null]);
    expect(await roadTimes('drive', [[cusco, pueblo]])).toEqual([null]);
    expect(net).toHaveBeenCalledTimes(1);
  });
  it('stops waiting for its turn when the run is stopped', async () => {
    net.mockImplementation(async () => json(routeAnswer()));
    const stop = new AbortController();
    await roadTimes('drive', [[fairfax, dulles]]);
    const second = roadTimes('walk', [[fairfax, dulles]], stop.signal);
    stop.abort();
    expect(await second).toEqual([null]);
    expect(net).toHaveBeenCalledTimes(1);
  });
  it('writes the address with the longitude first', () => {
    expect(osrmUrl('route', 'bike', [fairfax, dulles], 'steps=false')).toBe('https://routing.openstreetmap.de/routed-bike/route/v1/driving/-77.3064,38.8462;-77.4565,38.9531?steps=false');
  });
});

describe('the line of a road', () => {
  const [a, b, c] = [{ lat: 41.14, lng: -8.61 }, { lat: 41.15, lng: -8.62 }, { lat: 41.16, lng: -8.6 }];
  /** A route answer through these places: [lng, lat], each place landing on the road at `spot`. */
  const lineAnswer = (coordinates: [number, number][], at: { lat: number; lng: number }[]) => ({ code: 'Ok', routes: [{ distance: 1, duration: 1, geometry: { type: 'LineString', coordinates } }], waypoints: spots(at) });
  const way: [number, number][] = [[-8.61, 41.14], [-8.615, 41.145], [-8.62, 41.15], [-8.61, 41.155], [-8.6, 41.16]];

  it('is cut where each place landed on the road, in latitude and longitude', () => {
    expect(cutLine(lineAnswer(way, [a, b, c]) as never, [a, b, c])).toEqual([
      [[41.14, -8.61], [41.145, -8.615], [41.15, -8.62]],
      [[41.15, -8.62], [41.155, -8.61], [41.16, -8.6]]
    ]);
  });
  it('cuts at the first time it passes, when the way comes by again', () => {
    const back: [number, number][] = [[-8.61, 41.14], [-8.62, 41.15], [-8.63, 41.16], [-8.62, 41.15], [-8.61, 41.14]];
    expect(cutLine(lineAnswer(back, [a, b, a]) as never, [a, b, a]).map((l) => l?.length)).toEqual([2, 4]);
  });
  it('is nothing where there is no road, no place on it, or no line in the answer', () => {
    expect(cutLine({ code: 'NoRoute' } as never, [a, b, c])).toEqual([null, null]);
    expect(cutLine(lineAnswer(way, [a, { lat: 42, lng: -8.62 }, c]) as never, [a, b, c])).toEqual([null, null]);
    expect(cutLine({ ...lineAnswer(way, [a, b, c]), routes: [{ geometry: 'abc' }] } as never, [a, b, c])).toEqual([null, null]);
  });
  it('keeps the corners and both ends when it has too many points', () => {
    const long: RoadLine = Array.from({ length: 500 }, (_, i) => (i <= 250 ? [41 + i * 0.001, -8] : [41.25, -8 + (i - 250) * 0.001]));
    const thin = thinLine(long);
    expect(thin.length).toBeLessThanOrEqual(MAX_LINE_POINTS);
    expect([thin[0], thin[thin.length - 1]]).toEqual([long[0], long[499]]);
    expect(thin).toContainEqual([41.25, -8]);
    expect(thinLine(long.slice(0, 5))).toHaveLength(5);
  });

  it('asks once for a whole chain, and never again for the same ways', async () => {
    net.mockImplementation(async () => json(lineAnswer(way, [a, b, c])));
    const first = await roadLines('walk', [a, b, c]);
    expect(first.map((l) => l?.length)).toEqual([3, 3]);
    const url = net.mock.calls[0][0];
    expect(url).toContain('/route/v1/');
    expect(url).toContain('geometries=geojson');
    expect(await roadLines('walk', [a, b, c])).toEqual(first);
    expect(net).toHaveBeenCalledTimes(1);
  });
  it('is only an extra: an error, a stop or one lone place gives no line', async () => {
    net.mockImplementation(async () => json({}, 500));
    expect(await roadLines('drive', [a, b])).toEqual([null]);
    expect(await roadLines('drive', [a])).toEqual([]);
    expect(await roadLines('drive', [a, c], AbortSignal.abort())).toEqual([null]);
  });
});
