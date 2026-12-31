// @vitest-environment node
// find_places keeps inside the time a chat turn gives it: a map server that hangs leaves time for the second one, and
// a slow photo never costs the list. Every request here is a fake and the clock is the test's own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlacesResultsArtifact } from '../../../../apiTypes.js';

const photos = vi.hoisted(() => ({ answer: (async () => ({ image: 'https://a.example/p.jpg' })) as (url: string) => Promise<{ image?: string }> }));
vi.mock('./unfurl.js', () => ({ unfurlUrl: (url: string) => photos.answer(url) }));
const { findPlaces } = await import('./places.js');
const { toolDeadlineMs } = await import('./toolDeadline.js');
const { __resetOverpass, OVERPASS_HEDGE_MS } = await import('../../lib/travel/overpass.js');
const { __resetProviderUsage } = await import('../../lib/providerUsage.js');

// A server of our own, then the public one.
const FIRST = 'osm.example';
const SECOND = 'overpass.private.coffee';

const LIMIT = toolDeadlineMs('find_places')!;
const never = (signal?: AbortSignal | null) =>
  new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
const after = <T,>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));
const found = () =>
  new Response(JSON.stringify({ elements: [{ lat: 38.72, lon: -9.14, tags: { name: 'Corner Cafe', amenity: 'cafe', website: 'https://a.example' } }] }));
const town = () => new Response(JSON.stringify([{ lat: '38.72', lon: '-9.14', display_name: 'Lisbon, Portugal' }]));

let asked: string[];
let server: (host: string, signal?: AbortSignal | null) => Promise<Response>;
/** How long the search took on the test's clock, and what came back. */
const search = async (near?: string, budgetMs?: number): Promise<{ ms: number; out?: PlacesResultsArtifact; error?: Error }> => {
  const from = Date.now();
  let settled: { ms: number; out?: PlacesResultsArtifact; error?: Error } | undefined;
  findPlaces({ query: 'coffee', ...(near ? { near } : { userLocation: { lat: 38.72, lng: -9.14 } }) }, undefined, budgetMs).then(
    (out) => (settled = { ms: Date.now() - from, out }),
    (error: Error) => (settled = { ms: Date.now() - from, error })
  );
  for (let i = 0; i < 60 && !settled; i += 1) await vi.advanceTimersByTimeAsync(1_000);
  return settled!;
};

beforeEach(() => {
  vi.stubEnv('OVERPASS_URL', `https://${FIRST}/api/interpreter`);
  vi.useFakeTimers();
  __resetOverpass();
  __resetProviderUsage();
  asked = [];
  photos.answer = async () => ({ image: 'https://a.example/p.jpg' });
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const host = new URL(url).host;
    asked.push(host);
    return server(host, init?.signal);
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('find_places inside its time', () => {
  it('the first map server hangs: the second one answers in time', async () => {
    server = (host, signal) => (host.startsWith('nominatim') ? after(2_000, town()) : host === FIRST ? never(signal) : after(5_000, found()));
    const { ms, out } = await search('Lisbon');
    expect(out?.results.map((p) => p.name)).toEqual(['Corner Cafe']);
    expect(asked).toEqual(['nominatim.openstreetmap.org', FIRST, SECOND]);
    expect(ms).toBeLessThan(LIMIT);
  });

  it('a quick answer needs one server; a slow one is waited for while the second is asked too', async () => {
    server = () => after(OVERPASS_HEDGE_MS - 1_000, found());
    expect((await search()).out?.results).toHaveLength(1);
    expect(asked).toEqual([FIRST]);
    __resetOverpass();
    asked = [];
    server = (host, signal) => (host === FIRST ? after(9_000, found()) : never(signal));
    expect((await search()).out?.results).toHaveLength(1);
    expect(asked).toEqual([FIRST, SECOND]);
  });

  it('photos that do not come in time are left out; the list is kept', async () => {
    server = (host) => (host.startsWith('nominatim') ? after(5_000, town()) : host === FIRST ? after(1_000, new Response('', { status: 429 })) : after(9_000, found()));
    photos.answer = () => after(15_000, { image: 'https://a.example/late.jpg' });
    const { ms, out } = await search('Lisbon');
    expect(out?.results[0]).toMatchObject({ name: 'Corner Cafe' });
    expect(ms).toBeLessThan(LIMIT);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(out?.results[0].image).toBeUndefined();
  });

  it('one website that never answers does not hold the list', async () => {
    server = (host) => (host.startsWith('nominatim') ? after(1_000, town()) : after(6_000, found()));
    photos.answer = () => after(60_000, {});
    const { ms, out } = await search('Lisbon');
    expect(out?.results).toHaveLength(1);
    expect(ms).toBeLessThanOrEqual(10_000);
  });

  it('asked after another source had its turn, both servers still share what is left', async () => {
    server = (host, signal) => (host === FIRST ? never(signal) : after(4_000, found()));
    const { ms, out } = await search(undefined, 12_000);
    expect(out?.results).toHaveLength(1);
    expect(ms).toBeLessThan(12_000);
  });

  it('nothing answers: it says so itself, before the turn gives up on it', async () => {
    server = (_host, signal) => never(signal);
    const { ms, error } = await search();
    expect(error).toBeInstanceOf(Error);
    expect(asked).toHaveLength(2);
    expect(ms).toBeLessThan(LIMIT);
  });
});
