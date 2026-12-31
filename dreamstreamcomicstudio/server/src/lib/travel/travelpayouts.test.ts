// Answers copied from the shapes in the public Data API docs (travelpayouts.github.io/slate) and a recorded client.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage, getProviderUsageSnapshot } from '../providerUsage.js';
import { __resetTravelpayouts, readSeen, seenByMonth, seenCurrency, seenFares } from './travelpayouts.js';

const ticket = {
  origin: 'CHI', destination: 'LIS', origin_airport: 'ORD', destination_airport: 'LIS', price: 512, airline: 'TP', flight_number: '218', departure_at: '2027-04-10T18:05:00-05:00',
  return_at: '2027-04-17T12:00:00+01:00', transfers: 0, return_transfers: 1, duration: 1100, duration_to: 500, duration_back: 600, link: '/search/ORD1004LIS17041?t=abc'
};
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const asked = (i = 0) => new URL(String(vi.mocked(fetch).mock.calls[i][0]));

beforeEach(() => {
  __resetTravelpayouts();
  __resetProviderUsage();
  vi.stubEnv('TRAVELPAYOUTS_TOKEN', 'test-token');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it('reads a ticket with its dates, stops and own link', () => {
  expect(readSeen({ success: true, currency: 'usd', data: [ticket] }, 'EUR')).toEqual([
    {
      price: 512, currency: 'USD', airlineCode: 'TP', depart: '2027-04-10', back: '2027-04-17', departs: '2027-04-10T18:05:00', returns: '2027-04-17T12:00:00', stops: 0, returnStops: 1,
      minutes: 500, returnMinutes: 600, flight: 'TP218', from: 'ORD', to: 'LIS', url: 'https://www.aviasales.com/search/ORD1004LIS17041?t=abc'
    }
  ]);
});

it('reads the grouped answer, an object keyed by month, and drops what has no price', () => {
  const data = { '2027-04': ticket, '2027-05': { ...ticket, price: 0 }, '2027-06': { ...ticket, departure_at: '' } };
  expect(readSeen({ success: true, data }, 'GBP').map((f) => [f.price, f.currency])).toEqual([[512, 'GBP']]);
  expect(readSeen({ success: false, data }, 'GBP')).toEqual([]);
  expect(readSeen(null, 'GBP')).toEqual([]);
});

it('never takes a link that leaves the site', () => {
  for (const link of ['//evil.example/x', 'https://evil.example', '/\\evil.example']) expect(readSeen({ success: true, data: [{ ...ticket, link }] }, 'USD')[0].url).toBeUndefined();
});

describe('asking', () => {
  it('always says which country buys, keeps the token in a header, and shares an answer', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ success: true, currency: 'usd', data: [ticket] }));
    const q = { from: 'ORD', to: 'LIS', market: 'US', currency: 'PEN', depart: '2027-04', back: '2027-04' };
    expect(await seenFares(q)).toMatchObject({ ok: true, fares: [{ price: 512 }] });
    await seenFares(q);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(asked().pathname).toBe('/aviasales/v3/prices_for_dates');
    expect(Object.fromEntries(asked().searchParams)).toMatchObject({ origin: 'ORD', destination: 'LIS', departure_at: '2027-04', return_at: '2027-04', one_way: 'false', market: 'us', currency: 'usd' });
    expect(asked().search).not.toContain('test-token');
    expect(vi.mocked(fetch).mock.calls[0][1]!.headers).toMatchObject({ 'X-Access-Token': 'test-token' });
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'travelpayouts')?.todayCalls).toBe(1);
  });
  it('groups by month for trips of a length', async () => {
    vi.mocked(fetch).mockResolvedValue(answer({ success: true, data: { '2027-04': ticket } }));
    await seenByMonth({ from: 'ORD', to: 'LIS', nights: { min: 3, max: 9 } });
    expect(asked().pathname).toBe('/aviasales/v3/grouped_prices');
    expect(Object.fromEntries(asked().searchParams)).toMatchObject({ group_by: 'month', min_trip_duration: '3', max_trip_duration: '9', market: 'us' });
  });
  it('keeps quiet without a token and says when it could not ask', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(answer({ success: false, error: 'bad currency' })).mockResolvedValueOnce(answer({}, 500));
    const q = { from: 'ORD', to: 'LIS', depart: '2027-04-12' };
    expect(await seenFares(q)).toEqual({ ok: false, why: 'refused' });
    expect(await seenFares(q)).toEqual({ ok: false, why: 'busy' });
    vi.stubEnv('TRAVELPAYOUTS_TOKEN', '');
    expect(await seenFares(q)).toEqual({ ok: false, why: 'no_key' });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it('asks only for money it is sure to know', () => {
    expect([seenCurrency('eur'), seenCurrency('PEN'), seenCurrency()]).toEqual(['EUR', 'USD', 'USD']);
  });
});
