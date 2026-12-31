// @vitest-environment node
// After a night flight the first night is not slept there. The rooms are asked for once more, for the nights that are
// left, and only when the service and the plan have room for it.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripBoardData } from '../../../../shared/trip/types.js';
import { tripView } from '../../../../shared/trip/when.js';
import { __resetProviderUsage, assertProviderBudget } from '../../lib/providerUsage.js';
import { __resetLiteapi } from '../../lib/travel/liteapi.js';
import { __resetSerpapi } from '../../lib/travel/serpapi.js';
import type { TripEnv, TripJob } from './contract.js';
import { __resetTrips, runTripWith, type EngineTools } from './engine.js';
import { staysJob } from './jobs/stays.js';

const PLACES: Record<string, object> = {
  austin: { name: 'Austin', country: 'United States', countryCode: 'US', lat: 30.27, lng: -97.74, tz: 'America/Chicago', currency: 'USD' },
  lisbon: { name: 'Lisbon', country: 'Portugal', countryCode: 'PT', lat: 38.72, lng: -9.14, tz: 'Europe/Lisbon', currency: 'EUR' },
  porto: { name: 'Porto', country: 'Portugal', countryCode: 'PT', lat: 41.15, lng: -8.61, tz: 'Europe/Lisbon', currency: 'EUR' }
};
const find: EngineTools['find'] = async (texts) => texts.map((text) => {
  const hit = PLACES[text.toLowerCase()];
  return [hit ? { text, place: { key: text.toLowerCase(), ...hit } as never } : { text, why: 'unknown' as const }];
});
const tools: EngineTools = { find, roads: async (_mode, pairs) => pairs.map(() => null), search: async () => ({ results: [], status: 'empty' }) as never, readPage: async () => null as never };

/** A flight out of Austin of so many minutes, which arrives by the clock of Lisbon. */
const flight = (minutes: number, wait = 0): TripJob => ({
  section: 'flights', step: 'trip_flights', ms: 20_000, key: () => `${minutes}`,
  run: async (env: TripEnv) => {
    await new Promise((done) => setTimeout(done, wait));
    const src = env.book.src({ url: 'https://example.com/fares', title: 'Fares', snippet: 'A fare' });
    return { patch: { legs: [{ key: 'out', kind: 'main', from: env.brief.origin!.key, to: 'lisbon', fromName: 'Austin', toName: 'Lisbon', options: [{ key: 'f', mode: 'flight', name: 'A flight', minutes, minutesBasis: 'live', pros: [], cons: [], links: [], src }] }] }, state: 'ready', note: 'One fare' };
  }
});

interface Ask { place: 'lisbon' | 'porto'; checkin: string; checkout: string }
let asks: Ask[];
/** What a night costs by its date: the first night of the trip is a dear one. */
const nightly = (day: string): number => (day === '2027-05-10' ? 300 : 100);
const daysFrom = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = Date.parse(from); d < Date.parse(to); d += 86_400_000) out.push(new Date(d).toISOString().slice(0, 10));
  return out;
};
let second: (url: URL) => Response | null;

beforeEach(() => {
  [__resetTrips, __resetProviderUsage, __resetLiteapi, __resetSerpapi].forEach((reset) => reset());
  asks = [];
  second = () => null;
  vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
    const url = new URL(u);
    const json = (v: unknown) => new Response(JSON.stringify(v));
    if (url.pathname.endsWith('/hotels/rates')) {
      const ask = JSON.parse(String(init?.body)) as { latitude: number; checkin: string; checkout: string };
      const place = ask.latitude > 40 ? 'porto' : 'lisbon';
      const again = asks.some((a) => a.place === place);
      asks.push({ place, checkin: ask.checkin, checkout: ask.checkout });
      const said = again ? second(url) : null;
      if (said) return said;
      const total = daysFrom(ask.checkin, ask.checkout).reduce((sum, d) => sum + nightly(d), 0);
      return json({
        data: ['a', 'b'].map((id) => ({ hotelId: `${place}-${id}`, roomTypes: [{ rates: [{ name: 'Double', boardName: 'Room Only', retailRate: { suggestedSellingPrice: [{ amount: total, currency: 'USD' }], taxesAndFees: [{ included: true, amount: 10, currency: 'USD' }] } }] }] })),
        hotels: ['a', 'b'].map((id) => ({ id: `${place}-${id}`, name: `${place} ${id} house`, rating: 9, reviewCount: 300, latitude: ask.latitude, longitude: -9 }))
      });
    }
    if (url.host === 'serpapi.com') {
      const [checkin, checkout] = [url.searchParams.get('check_in_date')!, url.searchParams.get('check_out_date')!];
      asks.push({ place: 'lisbon', checkin, checkout });
      const days = daysFrom(checkin, checkout);
      return json({ properties: [{ name: 'Google House', overall_rating: 4.5, reviews: 90, rate_per_night: { extracted_lowest: Math.round(days.reduce((s, d) => s + nightly(d), 0) / days.length) }, gps_coordinates: { latitude: 38.72, longitude: -9.14 } }] });
    }
    return new Response('{}', { status: 404 });
  });
  process.env.LITEAPI_API_KEY = 'test-key';
});
afterEach(() => {
  delete process.env.LITEAPI_API_KEY;
  delete process.env.SERPAPI_API_KEY;
  vi.unstubAllGlobals();
});

const planned = async (jobs: TripJob[], args: object = {}, more: EngineTools = {}): Promise<TripBoardData> => {
  const run = await runTripWith({ stops: ['Lisbon'], from: 'Austin', start: '2027-05-10', nights: 5, adults: 2, ...args }, { ask: async () => null, now: () => new Date('2026-12-30T15:00:00Z'), jobs }, { ...tools, ...more });
  if (run.ok === false) throw new Error(run.say);
  return run.board;
};
const NIGHT = 11 * 60;

describe('the nights they really sleep there', () => {
  it('asks for the rooms once more after a night flight, without the night on the way', async () => {
    const board = await planned([flight(NIGHT), staysJob]);
    expect(asks).toEqual([{ place: 'lisbon', checkin: '2027-05-10', checkout: '2027-05-15' }, { place: 'lisbon', checkin: '2027-05-11', checkout: '2027-05-15' }]);
    const price = board.stays[0].price!;
    // Five nights with the dear one came to 140 a night.
    expect(price).toMatchObject({ low: 100, currency: 'USD', per: 'night', basis: 'live', when: '2027-05-11' });
    expect(price.covers).toContain('average over 4 nights');
    // The figure stands on the second answer, in its own words.
    expect(board.sources.find((s) => s.key === price.src[0])?.snippet).toContain('USD 400 for 4 nights from 2027-05-11');
    // The guests' score still stands on the first one.
    expect(board.sources.some((s) => s.key === board.stays[0].rating!.src[0])).toBe(true);
    // Four nights in one room, as the board and the words for the chat count them.
    expect(tripView(board, { start: '2027-05-10', nights: 5 }).budget?.lines.find((l) => l.key === 'stays')?.low).toBe(400);
  });

  it('asks nobody twice when they land on the day they leave, or when nobody knows', async () => {
    await planned([flight(60), staysJob], { from: 'Porto' });
    expect(asks).toHaveLength(1);
    __resetTrips();
    __resetLiteapi();
    asks = [];
    await planned([staysJob]);
    expect(asks).toHaveLength(1);
  });

  it('several stops: only the one whose nights changed', async () => {
    const board = await planned([flight(NIGHT), staysJob], { stops: ['Lisbon', 'Porto'], nightsPerStop: [3, 2] });
    expect(asks.filter((a) => a.place === 'porto')).toEqual([{ place: 'porto', checkin: '2027-05-13', checkout: '2027-05-15' }]);
    expect(asks.filter((a) => a.place === 'lisbon').map((a) => a.checkin)).toEqual(['2027-05-10', '2027-05-11']);
    expect(board.stays.map((s) => `${s.placeKey} ${s.price!.when}`).sort()).toEqual(['lisbon 2027-05-11', 'lisbon 2027-05-11', 'porto 2027-05-13', 'porto 2027-05-13']);
  });

  it('keeps the price it had when the service does not name the hotel again, or does not answer', async () => {
    second = () => new Response(JSON.stringify({ data: [], hotels: [] }));
    const board = await planned([flight(NIGHT), staysJob]);
    expect(asks).toHaveLength(2);
    expect(board.stays[0].price).toMatchObject({ low: 140, when: '2027-05-10' });
    expect(board.stays[0].price!.covers).toContain('average over 5 nights');
    [__resetTrips, __resetLiteapi].forEach((reset) => reset());
    asks = [];
    second = () => new Response('', { status: 503 });
    expect((await planned([flight(NIGHT), staysJob])).stays[0].price).toMatchObject({ low: 140, when: '2027-05-10' });
  });

  it('leaves the day of a small service to the first questions of others', async () => {
    delete process.env.LITEAPI_API_KEY;
    process.env.SERPAPI_API_KEY = 'test-key';
    const fresh = await planned([flight(NIGHT), staysJob]);
    expect(asks.map((a) => a.checkin)).toEqual(['2027-05-10', '2027-05-11']);
    expect(fresh.stays[0].price).toMatchObject({ low: 100, when: '2027-05-11' });
    [__resetTrips, __resetSerpapi, __resetProviderUsage].forEach((reset) => reset());
    asks = [];
    for (let i = 0; i < 4; i += 1) assertProviderBudget('https://serpapi.com/search');
    expect((await planned([flight(NIGHT), staysJob])).stays[0].price).toMatchObject({ low: 140, when: '2027-05-10' });
    expect(asks).toHaveLength(1);
  });

  it('does without when the plan has no time left for it', async () => {
    const board = await planned([flight(NIGHT, 900), staysJob], {}, { totalMs: 2_800 });
    expect(asks).toHaveLength(1);
    expect(board.stays[0].price).toMatchObject({ low: 140, when: '2027-05-10' });
  });
});
