// @vitest-environment node
// Answer shape: wiki.openstreetmap.org/wiki/Overpass_API (JSON output, `out center`), including the `remark` a server
// adds when it gives up half way. Nothing here reaches a server.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage, getProviderUsageSnapshot } from '../providerUsage.js';
import { __resetOverpass, FOOD_FILTER, foodQuery, LODGING_FILTER, namedQuery, namePattern, osmPlaces, OVERPASS_HEDGE_MS, osmUrl, parseOsm } from './overpass.js';

const cusco = { lat: -13.516812, lng: -71.978771 };
const body = {
  version: 0.6,
  elements: [
    { type: 'node', id: 1, lat: -13.5171, lon: -71.9771, tags: { amenity: 'restaurant', name: 'Green Point', 'diet:vegan': 'only', 'name:de': 'x', opening_hours: 'Mo-Su 08:00-22:00' } },
    { type: 'way', id: 2, center: { lat: -13.515, lon: -71.98 }, tags: { amenity: 'cafe', name: '緑の茶屋', 'name:en': 'Green Teahouse' } },
    { type: 'node', id: 1, lat: -13.5171, lon: -71.9771, tags: { amenity: 'restaurant', name: 'Green Point' } },
    { type: 'node', id: 3, lat: 1, lon: 1, tags: { amenity: 'restaurant' } }
  ]
};

describe('parseOsm', () => {
  it('reads points and buildings once each, with a name a reader can read', () => {
    const places = parseOsm(body);
    expect(places.map((p) => [p.type, p.id, p.name, p.lat])).toEqual([['node', 1, 'Green Point', -13.5171], ['way', 2, 'Green Teahouse', -13.515]]);
    expect(places[0].tags['name:de']).toBeUndefined();
    expect(places[0].tags['diet:vegan']).toBe('only');
    expect(places[1].names).toEqual(['緑の茶屋', 'Green Teahouse']);
    expect(osmUrl(places[1])).toBe('https://www.openstreetmap.org/way/2');
  });
  it('a search that did not finish is a failure, not an empty town', () => {
    expect(() => parseOsm({ elements: [], remark: 'runtime error: Query timed out in "query" at line 1 after 21 seconds.' })).toThrow();
    expect(() => parseOsm('<html>')).toThrow();
    expect(parseOsm({ elements: [] })).toEqual([]);
  });
});

describe('queries', () => {
  it('asks for everything about food in one go, places that fit first, and sends no exact position', () => {
    const q = foodQuery(cusco, ['["diet:vegan"~"^(only|yes|limited)$"]']);
    expect(q).toContain(`nwr${FOOD_FILTER}(around:2000,-13.517,-71.979)->.food;`);
    expect(q.indexOf('.fit out center')).toBeLessThan(q.indexOf('.rest out center'));
    expect(q).not.toContain('-13.5168');
    expect(foodQuery(cusco, [])).not.toContain('.fit');
  });
  it('finds a name however its accents are written', () => {
    const re = new RegExp(namePattern(['cafe', 'andina']), 'i');
    expect(re.test('Café Restaurante Andina')).toBe(true);
    expect(re.test('Andina Café')).toBe(false);
    expect(namePattern(['緑の茶屋'])).toBe('緑の茶屋');
    // Korean is taken apart when names are compared, and must be whole again for the map.
    expect(namePattern(['호텔'.normalize('NFKD')])).toBe('호텔'.normalize('NFC'));
  });
  it('looks names up together, in the map name and the English one', () => {
    const q = namedQuery(cusco, LODGING_FILTER, [['tierra', 'viva'], []], 15_000)!;
    expect(q).toContain('nwr.all["name"~"');
    expect(q).toContain('nwr.all["name:en"~"');
    expect(namedQuery(cusco, LODGING_FILTER, [[]], 100)).toBeNull();
  });
});

describe('asking the servers', () => {
  let asked: string[];
  let answer: (host: string, signal?: AbortSignal | null) => Promise<Response>;
  const ok = () => new Response(JSON.stringify(body));
  const after = <T,>(ms: number, v: () => T) => new Promise<T>((r) => setTimeout(() => r(v()), ms));
  const never = (signal?: AbortSignal | null) => new Promise<never>((_, no) => signal?.addEventListener('abort', () => no(new DOMException('aborted', 'AbortError'))));

  beforeEach(() => {
    vi.useFakeTimers();
    __resetOverpass();
    __resetProviderUsage();
    asked = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      asked.push(new URL(url).host);
      return answer(asked[asked.length - 1], init?.signal);
    });
  });
  afterEach(() => {
    delete process.env.OVERPASS_URL;
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps an answer for the day and counts one call', async () => {
    answer = async () => ok();
    await osmPlaces('q');
    expect(await osmPlaces('q')).toHaveLength(2);
    expect(asked).toEqual(['overpass.private.coffee']);
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'overpass')?.todayCalls).toBe(1);
  });
  it('a refusal moves on at once; a silent server gets company', async () => {
    process.env.OVERPASS_URL = 'https://osm.example/api/interpreter';
    answer = async (host) => (host === 'overpass.private.coffee' ? ok() : new Response('busy', { status: 429 }));
    expect(await osmPlaces('a')).toHaveLength(2);
    answer = (host, signal) => (host === 'overpass.private.coffee' ? after(1_000, ok) : never(signal));
    const slow = osmPlaces('b');
    await vi.advanceTimersByTimeAsync(OVERPASS_HEDGE_MS + 1_100);
    expect(await slow).toHaveLength(2);
  });
  it('the slower server is let go, which is no fault of the map service', async () => {
    process.env.OVERPASS_URL = 'https://osm.example/api/interpreter';
    answer = (host, signal) => (host === 'overpass.private.coffee' ? after(1_000, ok) : never(signal));
    const slow = osmPlaces('g');
    await vi.advanceTimersByTimeAsync(OVERPASS_HEDGE_MS + 1_100);
    expect(await slow).toHaveLength(2);
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'overpass')).toMatchObject({ todayCalls: 2, todayErrors: 0 });
  });
  it('a server of our own comes first', async () => {
    process.env.OVERPASS_URL = 'https://osm.example/api/interpreter';
    answer = async () => ok();
    await osmPlaces('c');
    expect(asked).toEqual(['osm.example']);
  });
  it('several of our own are asked in order, and nobody else is told but the one public server', async () => {
    process.env.OVERPASS_URL = 'https://one.example/api, https://two.example/api, not an address';
    answer = async () => new Response('busy', { status: 429 });
    await expect(osmPlaces('f')).rejects.toThrow();
    expect(asked).toEqual(['one.example', 'two.example', 'overpass.private.coffee']);
  });
  it('nobody answers: an error, and one caller leaving does not stop the others', async () => {
    answer = async () => new Response('', { status: 504 });
    await expect(osmPlaces('d')).rejects.toThrow();
    answer = () => after(2_000, ok);
    const stop = new AbortController();
    const one = osmPlaces('e', { signal: stop.signal });
    const two = osmPlaces('e');
    const left = expect(one).rejects.toMatchObject({ name: 'AbortError' });
    stop.abort();
    await left;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await two).toHaveLength(2);
    expect(asked.filter((h) => h === 'overpass.private.coffee')).toHaveLength(2);
  });
});
