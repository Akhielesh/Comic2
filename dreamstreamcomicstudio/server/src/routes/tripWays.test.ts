// @vitest-environment node
// The figures of a saved trip board that only a map service may tell: asked for by key, answered from now, kept nowhere.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const g = vi.hoisted(() => ({ ready: vi.fn(() => true), transit: vi.fn(), drive: vi.fn(), room: vi.fn(() => 1) }));
const store = vi.hoisted(() => ({ now: null as unknown }));
vi.mock('../middleware/rateLimitStore.js', async (real) => ({ ...(await real<object>()), getRateLimitStore: () => store.now }));
vi.mock('../lib/providerUsage.js', async (real) => ({ ...(await real<object>()), providerRoomToday: g.room }));
vi.mock('../lib/travel/googleRoutes.js', async (real) => ({ ...(await real<object>()), hasGoogleRoutes: g.ready, googleTransit: g.transit, googleDrive: g.drive }));
import { planMoves } from '../ai/trip/jobs/ground.js';
import { MOST_LEGS } from '../../../shared/trip/lent.js';
import type { TripBrief } from '../../../shared/trip/types.js';
import { InMemoryRateLimitStore } from '../middleware/rateLimitStore.js';
import { TRIP_WAYS_LIMITS, tripWaysRouter } from './tripWays.js';

const brief = {
  title: 'Lisbon and Porto', windowFrom: '2027-03-01', windowTo: '2027-10-31', nights: 6, adults: 2, diet: [], pace: 'steady', interests: [], mustDo: [], avoid: [], assumed: [],
  stops: [
    { key: 'lisbon', name: 'Lisbon', country: 'Portugal', countryCode: 'PT', lat: 38.7223, lng: -9.1393, tz: 'Europe/Lisbon', nights: 4 },
    { key: 'porto', name: 'Porto', country: 'Portugal', countryCode: 'PT', lat: 41.1579, lng: -8.6291, tz: 'Europe/Lisbon', nights: 2 }
  ]
} as unknown as TripBrief;
const between = planMoves(brief).find((m) => m.kind === 'between')!.key;

let server: Server;
let url = '';
beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/x', tripWaysRouter);
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/x`;
});
afterAll(() => new Promise((r) => server.close(r)));
beforeEach(() => {
  g.ready.mockReturnValue(true);
  g.room.mockReturnValue(1);
  store.now = new InMemoryRateLimitStore();
  g.transit.mockReset().mockResolvedValue([{ minutes: 185, rides: [{ mode: 'train', minutes: 170, line: 'Alfa Pendular', agency: 'CP' }], fare: { amount: 31, currency: 'EUR' } }]);
  g.drive.mockReset().mockResolvedValue({ minutes: 185, km: 313, offKm: 0 });
});
const send = async (body: unknown) => {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

describe('POST /api/chat/trip-ways', () => {
  it('answers for the journeys that were asked for, with the keys the board uses', async () => {
    const { status, body } = await send({ trip: { tripId: 't1', brief, when: { start: '2027-06-28', nights: 6 } }, legs: [between, 'ground-nowhere-else'] });
    expect(status).toBe(200);
    expect(body.legs).toHaveLength(1);
    expect(body.legs[0]).toMatchObject({ key: between, ways: [{ mode: 'train', name: 'CP Alfa Pendular', minutes: 185, stops: 0, price: { low: 31, currency: 'EUR', per: 'person' } }, { mode: 'car', minutes: 185, km: 313, basis: 'estimate' }] });
    expect(g.transit).toHaveBeenCalledTimes(1);
  });

  it('says so when there is nothing to look at, and asks nobody without a key', async () => {
    expect((await send({ trip: { tripId: 't1', brief }, legs: ['stays'] })).status).toBe(400);
    expect((await send({ legs: [between] })).status).toBe(400);
    g.ready.mockReturnValue(false);
    expect((await send({ trip: { tripId: 't1', brief }, legs: [between] })).body).toEqual({ legs: [] });
    expect(g.transit).not.toHaveBeenCalled();
  });

  it('cannot be called in a loop to use up the day of everybody', async () => {
    const body = { trip: { tripId: 't1', brief }, legs: [between] };
    const seen: number[] = [];
    for (let i = 0; i < 14; i += 1) seen.push((await send(body)).status);
    expect(seen).toEqual([...Array(12).fill(200), 429, 429]);
    expect(g.transit).toHaveBeenCalledTimes(TRIP_WAYS_LIMITS[0].maxRequests);
    // The questions are for the few journeys on screen: as many journeys in a day as when one question was for a whole board.
    expect(TRIP_WAYS_LIMITS[1]).toMatchObject({ windowMs: 86_400_000, maxRequests: 40 });
    expect(TRIP_WAYS_LIMITS[1].maxRequests * MOST_LEGS).toBe(120);
  });

  it('keeps the rest of the day for new plans, and says so instead of an empty answer', async () => {
    g.room.mockReturnValue(0.3);
    const { status, body } = await send({ trip: { tripId: 't1', brief }, legs: [between] });
    expect(status).toBe(503);
    expect(body.error.message).toContain('try again later');
    expect(g.transit).not.toHaveBeenCalled();
  });

  it('leaves a journey empty when the service has no answer', async () => {
    g.transit.mockResolvedValue(null);
    g.drive.mockResolvedValue(null);
    expect((await send({ trip: { tripId: 't1', brief }, legs: [between] })).body).toEqual({ legs: [{ key: between, ways: [] }] });
  });

  it('answers for so many journeys in one question, and no more', async () => {
    const { MOST_LEGS: most } = await import('../../../shared/trip/lent.js');
    const five = { ...brief, stops: ['a', 'b', 'c', 'd', 'e'].map((key, i) => ({ ...brief.stops[0], key, name: `Town ${key}`, lat: 38.7 + i, nights: 1 })) };
    const keys = planMoves(five as unknown as TripBrief).filter((m) => m.kind === 'between').map((m) => m.key);
    expect(keys.length).toBeGreaterThan(most);
    expect((await send({ trip: { tripId: 't1', brief: five }, legs: keys })).body.legs).toHaveLength(most);
  });
});

describe('the way from the airport at the hour they land', () => {
  const home = { key: 'chicago', name: 'Chicago', country: 'United States', countryCode: 'US', lat: 41.88, lng: -87.63, tz: 'America/Chicago' };
  const flown = { ...brief, origin: home, stops: [{ ...brief.stops[0], airport: { iata: 'LIS', name: 'Lisbon Airport' } }, brief.stops[1]] } as unknown as TripBrief;
  const arrive = planMoves(flown).find((m) => m.role === 'arrive')!.key;
  /** Ahead of any day this test is run on, and inside the hundred days a timetable is out for. */
  const start = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  const next = new Date(Date.parse(`${start}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const trip = { tripId: 't1', brief: { ...flown, windowFrom: start, windowTo: new Date(Date.parse(start) + 90 * 86_400_000).toISOString().slice(0, 10) }, when: { start, nights: 6 } };
  /** 23:40 in Lisbon, whatever the season. */
  const landed = () => g.transit.mock.calls[0][2] as Date;
  const clock = (d: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', hour: '2-digit', minute: '2-digit' }).format(d);

  it('asks for that hour, says when the next ride leaves by the clocks there, and leaves the road alone when it is known', async () => {
    g.transit.mockImplementation(async (_a: unknown, _b: unknown, at: Date) => [{ minutes: 32, leaves: new Date(at.getTime() + 32 * 60_000).toISOString(), rides: [{ mode: 'metro', minutes: 20, line: 'Red Line', agency: 'Sample Metro', everyMinutes: 20 }] }]);
    const { body } = await send({ trip, legs: [{ key: arrive, at: `${start}T23:40`, figures: false }] });
    expect(clock(landed())).toBe('23:40');
    expect(body.legs).toEqual([{ key: arrive, at: `${start}T23:40`, hour: 'read', ways: [expect.objectContaining({ mode: 'metro', name: 'Sample Metro Red Line', minutes: 32, leaves: `${next}T00:12`, runs: 'Every 20 minutes at that hour' })] }]);
    expect(g.drive).not.toHaveBeenCalled();
  });

  it('asks for the road too when the board has lost its figures', async () => {
    const { body } = await send({ trip, legs: [{ key: arrive, at: `${start}T23:40` }] });
    expect(body.legs[0].ways.map((w: { mode: string }) => w.mode)).toEqual(['train', 'car']);
  });

  it('says that it was not checked when the service has no timetable there, which is not the same as no train', async () => {
    g.transit.mockResolvedValue(null);
    expect((await send({ trip, legs: [{ key: arrive, at: `${start}T23:40`, figures: false }] })).body.legs).toEqual([{ key: arrive, at: `${start}T23:40`, hour: 'unchecked', ways: [] }]);
    g.transit.mockResolvedValue([]);
    expect((await send({ trip, legs: [{ key: arrive, at: `${start}T23:40`, figures: false }] })).body.legs).toEqual([{ key: arrive, at: `${start}T23:40`, hour: 'read', ways: [] }]);
  });

  it('reads the same weekday of another week when the timetable is not out, and tells the hours on their own day', async () => {
    const late = new Date(Date.parse(`${start}T00:00:00Z`) + 140 * 86_400_000).toISOString().slice(0, 10);
    g.transit.mockImplementation(async (_a: unknown, _b: unknown, at: Date) => [{ minutes: 32, leaves: new Date(at.getTime() + 60_000).toISOString(), rides: [{ mode: 'metro', minutes: 20, line: 'Red Line' }], fare: { amount: 2, currency: 'EUR' } }]);
    const far = { ...trip, brief: { ...trip.brief, windowTo: new Date(Date.parse(late) + 30 * 86_400_000).toISOString().slice(0, 10) }, when: { start: late, nights: 6 } };
    const { body } = await send({ trip: far, legs: [{ key: arrive, at: `${late}T23:40`, figures: false }] });
    expect(landed().toISOString() < `${late}T00:00`).toBe(true);
    expect(landed().getUTCDay()).toBe(new Date(`${late}T12:00:00Z`).getUTCDay());
    expect(body.legs[0]).toMatchObject({ hour: 'typical', ways: [{ leaves: `${late}T23:41`, price: { low: 2, basis: 'reported' } }] });
    // Its fare is the usual one, so it names no day and is never "not for your dates".
    expect(body.legs[0].ways[0].price.when).toBeUndefined();
  });

  it('takes an hour only for a way from an airport, only around the trip, and only when it is one', async () => {
    const asked = async (legs: unknown[]) => {
      g.transit.mockClear();
      await send({ trip, legs });
      return g.transit.mock.calls.map((c) => clock(c[2] as Date));
    };
    expect(await asked([{ key: between, at: `${start}T23:40` }])).toEqual(['09:00']);
    expect(await asked([{ key: arrive, at: '2031-01-01T23:40' }])).toEqual(['09:00']);
    expect(await asked([{ key: arrive, at: 'midnight' }])).toEqual(['09:00']);
    expect(await asked([{ key: arrive, at: `${start}T99:99`, figures: false }])).toEqual([]);
  });
});
