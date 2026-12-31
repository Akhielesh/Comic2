// Answers copied from the shapes the vendor documents (ignav.com/docs/response-format, /docs/cheapest-dates and its
// public client's recorded fixtures); nothing here was fetched live.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage, getProviderUsageSnapshot } from '../providerUsage.js';
import { connectionsOf, leaveOn, partyOf, partyWords } from './fares.js';
import { __resetIgnav, ignavCalendar, ignavFares, readCalendar, readFares } from './ignav.js';

const seg = (code: string, n: string, from: string, to: string, out: string, outUtc: string, back: string, backUtc: string) => ({
  marketing_carrier_code: code, flight_number: n, operating_carrier_name: 'TAP Air Portugal', departure_airport: from, departure_time_local: out, departure_timezone: 'America/Chicago',
  departure_time_utc: outUtc, arrival_airport: to, arrival_time_local: back, arrival_timezone: 'Europe/Lisbon', arrival_time_utc: backUtc, duration_minutes: 480, aircraft: 'Airbus A330'
});
const outbound = { carrier: 'TAP Air Portugal', duration_minutes: 500, segments: [seg('TP', '218', 'ORD', 'LIS', '2027-04-12T18:05:00', '2027-04-12T23:05:00Z', '2027-04-13T08:25:00', '2027-04-13T07:25:00Z')] };
const inbound = { carrier: 'TAP Air Portugal', duration_minutes: 540, segments: [seg('TP', '217', 'LIS', 'ORD', '2027-04-18T12:00:00', '2027-04-18T11:00:00Z', '2027-04-18T15:00:00', '2027-04-18T20:00:00Z')] };
const trip = (amount: unknown, extra: object = {}) => ({ price: { amount, currency: 'USD', status: 'verified' }, outbound, inbound, cabin_class: 'economy', ignav_id: 'x', bags: { checked: 0, carry_on: 1 }, ...extra });

const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const calls = () => vi.mocked(fetch).mock.calls.map(([url, init]) => ({ url: String(url), init: init!, body: JSON.parse(String(init!.body)) }));
const ask = { legs: [{ from: 'ORD', to: 'LIS', date: '2027-04-12' }, { from: 'LIS', to: 'ORD', date: '2027-04-18' }], adults: 2, market: 'us' };

beforeEach(() => {
  __resetIgnav();
  __resetProviderUsage();
  vi.stubEnv('IGNAV_API_KEY', 'test-key');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('reading an answer', () => {
  it('reads a round trip with stops, times, zones and bags', () => {
    const [f] = readFares({ itineraries: [trip(1280)] }, 2);
    expect(f).toMatchObject({ total: 1280, currency: 'USD', confirmed: true, bags: { cabin: 1, checked: 0 } });
    expect(f.legs[0]).toMatchObject({ airline: 'TAP Air Portugal', airlineCode: 'TP', minutes: 500, stops: 0 });
    expect(f.legs[0].segments[0]).toMatchObject({ flight: 'TP218', from: 'ORD', to: 'LIS', departs: '2027-04-12T18:05:00', arriveTz: 'Europe/Lisbon' });
  });
  it('leaves out a fare without a price, without a way back, or with a flight it cannot read', () => {
    const broken = { ...outbound, segments: [outbound.segments[0], { flight_number: '9' }] };
    const list = [trip(null), trip(0), trip(900, { inbound: undefined }), trip(900, { outbound: broken }), trip(900, { price: { amount: 900 } })];
    expect(readFares({ itineraries: list }, 2)).toEqual([]);
    expect(readFares('not an answer', 1)).toEqual([]);
  });
  it('does not take unknown bags for none', () => {
    expect(readFares({ itineraries: [trip(500, { bags: undefined })] }, 2)[0].bags).toBeUndefined();
    expect(readFares({ itineraries: [trip(500, { bags: { checked: null } })] }, 2)[0].bags).toBeUndefined();
  });
  it('reads priced days only', () => {
    const dates = [
      { departure_date: '2027-04-02', return_date: '2027-04-08', price: { amount: 1000.5, currency: 'USD', status: 'unverified' }, status: 'priced' },
      { departure_date: '2027-04-03', price: null, status: 'no_price' }
    ];
    expect(readCalendar({ dates })).toEqual([{ depart: '2027-04-02', back: '2027-04-08', total: 1000.5, currency: 'USD' }]);
  });
});

describe('asking', () => {
  it('asks once for a round trip, with the key in a header, and shares the answer', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ itineraries: [trip(1500), trip(1280)], observed_at: '2026-12-30T12:00:00Z' }));
    const [a, b] = await Promise.all([ignavFares(ask), ignavFares(ask)]);
    expect(a).toMatchObject({ ok: true, checkedAt: '2026-12-30T12:00:00.000Z' });
    expect(a.ok && a.fares.map((f) => f.total)).toEqual([1280, 1500]);
    expect(b).toEqual(a);
    expect(calls()).toHaveLength(1);
    expect(calls()[0].url).toBe('https://ignav.com/api/fares/round-trip');
    expect(calls()[0].body).toEqual({ origin: 'ORD', destination: 'LIS', departure_date: '2027-04-12', return_date: '2027-04-18', market: 'US', adults: 2, cabin_class: 'economy' });
    expect(calls()[0].init.headers).toMatchObject({ 'X-Api-Key': 'test-key' });
    expect(calls()[0].init.redirect).toBe('error');
    expect(getProviderUsageSnapshot().find((r) => r.provider === 'ignav')?.todayCalls).toBe(1);
  });
  it('asks for one way, and for a trip home from another town, on their own addresses', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ itineraries: [{ ...trip(700), outbound: undefined, inbound: undefined, legs: [outbound, inbound] }] }));
    await ignavFares({ ...ask, legs: ask.legs.slice(0, 1), nonstop: true });
    const jaw = await ignavFares({ ...ask, legs: [ask.legs[0], { from: 'OPO', to: 'ORD', date: '2027-04-18' }], children: 1 });
    expect(jaw.ok && jaw.fares[0].legs).toHaveLength(2);
    expect(calls().map((c) => c.url.split('/api')[1])).toEqual(['/fares/one-way', '/fares/search']);
    expect(calls()[0].body.max_stops).toBe(0);
    expect(calls()[1].body).toMatchObject({ children: 1, legs: [{ origin: 'ORD', destination: 'LIS', departure_date: '2027-04-12' }, { origin: 'OPO', destination: 'ORD', departure_date: '2027-04-18' }] });
  });
  it('sends nothing without a key', async () => {
    vi.stubEnv('IGNAV_API_KEY', '');
    expect(await ignavFares(ask)).toEqual({ ok: false, why: 'no_key' });
    expect(await ignavCalendar({ from: 'ORD', to: 'LIS', start: '2027-04-01', end: '2027-04-30', adults: 1 })).toEqual({ ok: false, why: 'no_key' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('asks by the ages of the children when each has one, and as before when not', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ itineraries: [trip(1500)] }));
    const one = { ...ask, legs: ask.legs.slice(0, 1) };
    await ignavFares({ ...one, children: 4, childAges: [0, 1, 9, 13] });
    await ignavFares({ ...one, adults: 1, children: 2, childAges: [0, 1] });
    // One age for two children, and a family the service cannot take in one question: a seat for each child.
    await ignavFares({ ...one, children: 2, childAges: [4] });
    await ignavFares({ ...one, adults: 8, children: 2, childAges: [4, 9] });
    const people = ({ adults, children, infants_on_lap, infants_in_seat }: Record<string, unknown>) => ({ adults, children, infants_on_lap, infants_in_seat });
    expect(calls().map((c) => people(c.body))).toEqual([
      { adults: 3, children: 1, infants_on_lap: 2, infants_in_seat: undefined },
      { adults: 1, children: undefined, infants_on_lap: 1, infants_in_seat: 1 },
      { adults: 2, children: 2, infants_on_lap: undefined, infants_in_seat: undefined },
      { adults: 8, children: 1, infants_on_lap: undefined, infants_in_seat: undefined }
    ]);
    expect(partyWords(partyOf(2, 2, [1, 9]))).toBe('2 adults and 2 children aged 1 and 9, 1 of them on a lap');
    expect(partyWords(partyOf(1, 1, [0]))).toBe('1 adult and 1 child aged under 1, on a lap');
    expect(partyWords(partyOf(2, 2))).toBe('2 adults and 2 children');
  });

  it('tells a route nobody flies from a service that did not answer', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(answer({ error: { type: 'not_found', code: 'route_not_found', message: '' } }, 404));
    expect(await ignavFares(ask)).toMatchObject({ ok: true, fares: [] });
    vi.mocked(fetch).mockResolvedValueOnce(answer({ error: { code: 'billing_required' } }, 402));
    expect(await ignavFares({ ...ask, adults: 3 })).toEqual({ ok: false, why: 'refused' });
    vi.mocked(fetch).mockResolvedValueOnce(answer({}, 429));
    expect(await ignavFares({ ...ask, adults: 4 })).toEqual({ ok: false, why: 'busy' });
  });
  it('asks again without a country it does not sell in, and once more after a passing fault', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(answer({ error: { code: 'invalid_request_body', field: 'market' } }, 400))
      .mockResolvedValueOnce(answer({ itineraries: [trip(800)] }));
    const r = await ignavFares({ ...ask, market: 'AQ' });
    expect(r.ok && r.fares).toHaveLength(1);
    expect(calls()[1].body).not.toHaveProperty('market');
    vi.mocked(fetch).mockResolvedValueOnce(answer({ error: { code: 'server_busy' } }, 503)).mockResolvedValueOnce(answer({ dates: [] }));
    expect(await ignavCalendar({ from: 'ORD', to: 'LIS', start: '2027-04-01', end: '2027-04-30', nights: 6, adults: 2 })).toMatchObject({ ok: true, days: [] });
    expect(calls()[3].body).toEqual({ origin: 'ORD', destination: 'LIS', departure_date_range: { start: '2027-04-01', end: '2027-04-30' }, stay_days: 6, market: 'US', adults: 2 });
  });
  it('stops at its daily budget without sending', async () => {
    vi.stubEnv('PROVIDER_BUDGETS', '{"ignav":{"perDay":0}}');
    __resetProviderUsage();
    expect(await ignavFares(ask)).toEqual({ ok: false, why: 'budget' });
    expect(fetch).not.toHaveBeenCalled();
  });
  it('lets one caller leave without spoiling the answer for the other', async () => {
    let send: (r: Response) => void = () => undefined;
    vi.mocked(fetch).mockImplementation(() => new Promise((done) => { send = done; }));
    const stop = new AbortController();
    const first = ignavFares(ask, stop.signal);
    const second = ignavFares(ask);
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    stop.abort();
    await expect(first).rejects.toBeTruthy();
    send(answer({ itineraries: [trip(640)] }));
    expect(await second).toMatchObject({ ok: true });
  });
});

describe('reading a journey', () => {
  const two = (arrives: string, departs: string, next = 'LHR') => ({
    airline: 'X', stops: 1, segments: [{ from: 'ORD', to: 'LHR', arrives }, { from: next, to: 'LIS', departs }]
  });
  it('measures a wait and knows a night from a long day', () => {
    expect(connectionsOf(two('2027-04-12T22:10:00', '2027-04-13T07:10:00'))).toEqual([{ at: 'LHR', minutes: 540, overnight: true }]);
    expect(connectionsOf(two('2027-04-12T08:00:00', '2027-04-12T17:30:00'))[0]).toMatchObject({ minutes: 570, overnight: false });
    // Two hours after midnight is late, not a night spent there.
    expect(connectionsOf(two('2027-04-12T02:00:00', '2027-04-12T04:00:00'))[0].overnight).toBe(false);
  });
  it('says nothing about a wait between two airports unless both clocks are known', () => {
    expect(connectionsOf(two('2027-04-12T08:00:00', '2027-04-12T12:00:00', 'LGW'))).toEqual([]);
    const leg = two('2027-04-12T08:00:00', '2027-04-12T12:00:00', 'LGW');
    Object.assign(leg.segments[0], { arrivesUtc: '2027-04-12T07:00:00Z' });
    Object.assign(leg.segments[1], { departsUtc: '2027-04-12T11:00:00Z' });
    expect(connectionsOf(leg)).toEqual([{ at: 'LHR', next: 'LGW', minutes: 240, overnight: false }]);
  });
  it('keeps a party inside what the services take', () => {
    expect(partyOf(8, 4)).toEqual({ adults: 8, children: 1, people: 9 });
    expect(partyWords({ adults: 1, children: 2 })).toBe('1 adult and 2 children');
  });
  it('passes work through when nobody can leave', async () => {
    expect(await leaveOn(undefined, Promise.resolve(3))).toBe(3);
  });
});
