// The fare answers follow the documented shapes (see lib/travel/ignav.test.ts and travelpayouts.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlightResultsArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetIgnav } from '../../lib/travel/ignav.js';
import { __resetTravelpayouts } from '../../lib/travel/travelpayouts.js';
import { flightSearchTool, googleFlightsUrl, seenOffer } from './flights.js';

const NOW = new Date('2026-12-30T12:00:00Z');
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const cardOf = (r: { artifacts?: { data: unknown }[] }) => r.artifacts![0].data as FlightResultsArtifact;
const seg = (flight: string, from: string, leaves: string, to: string, lands: string) => ({
  marketing_carrier_code: 'VS', flight_number: flight, operating_carrier_name: 'Virgin Atlantic', departure_airport: from, departure_time_local: leaves, departure_timezone: 'A/B', arrival_airport: to, arrival_time_local: lands, arrival_timezone: 'C/D'
});
const itinerary = (amount: number, extra: object = {}) => ({
  price: { amount, currency: 'USD', status: 'verified' },
  outbound: { carrier: 'Virgin Atlantic', duration_minutes: 1710, segments: [seg('56', 'IAD', '2027-07-07T22:55:00', 'LHR', '2027-07-08T10:00:00'), seg('300', 'LHR', '2027-07-08T21:05:00', 'BLR', '2027-07-09T12:55:00')] },
  inbound: { carrier: 'Virgin Atlantic', duration_minutes: 1300, segments: [seg('301', 'BLR', '2027-07-20T14:00:00', 'IAD', '2027-07-20T23:00:00')] },
  bags: { checked: 1, carry_on: 1 }, ...extra
});
const round = { origin: 'iad', destination: 'BLR', departureDate: '2027-07-07', returnDate: '2027-07-20', adults: 2 };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  __resetIgnav();
  __resetTravelpayouts();
  __resetProviderUsage();
  vi.stubEnv('IGNAV_API_KEY', '');
  vi.stubEnv('TRAVELPAYOUTS_TOKEN', '');
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('googleFlightsUrl', () => {
  it('opens the exact route and dates', () => {
    expect(decodeURIComponent(googleFlightsUrl('IAD', 'BLR', '2027-07-07'))).toContain('Flights from IAD to BLR on 2027-07-07');
    expect(decodeURIComponent(googleFlightsUrl('IAD', 'BLR', '2027-07-07', '2027-07-20'))).toContain('on 2027-07-07 through 2027-07-20');
  });
});

describe('what it refuses', () => {
  it.each([
    [{ ...round, origin: 'Washington' }, /IATA/],
    [{ ...round, destination: 'IAD' }, /two different/],
    [{ ...round, departureDate: '2027-02-31' }, /departure date/],
    [{ ...round, returnDate: '2027-07-01' }, /not before/],
    [{ ...round, departureDate: '2026-12-01', returnDate: undefined }, /in the past/]
  ])('%#: asks for what is missing and sends nothing', async (args, words) => {
    vi.stubEnv('IGNAV_API_KEY', 'k');
    const r = await flightSearchTool.execute(args);
    expect(r.content).toMatch(words);
    expect(r.artifacts).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('without a key', () => {
  it('gives a link to the exact dates, no price, and says why', async () => {
    const r = await flightSearchTool.execute(round);
    expect(cardOf(r)).toMatchObject({ origin: 'IAD', offers: [], live: false, returnDate: '2027-07-20' });
    expect(cardOf(r).searchUrl).toContain('google.com/travel/flights');
    expect(r.content).toMatch(/do not quote/i);
    expect(r.notice?.fix).toContain('IGNAV_API_KEY');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('live fares', () => {
  beforeEach(() => vi.stubEnv('IGNAV_API_KEY', 'k'));

  it('shows one share of the price, both ways, and what the price covers', async () => {
    vi.mocked(fetch).mockResolvedValue(answer({ itineraries: [itinerary(2000), itinerary(1801)], observed_at: '2026-12-30T11:59:00Z' }));
    const r = await flightSearchTool.execute(round);
    const card = cardOf(r);
    expect(card).toMatchObject({ live: true, adults: 2, asOf: '2026-12-30T11:59:00.000Z' });
    expect(card.offers.map((o) => o.price)).toEqual([900.5, 1000]);
    expect(card.offers[0]).toMatchObject({
      airline: 'Virgin Atlantic', airlineCode: 'VS', currency: 'USD', covers: 'round trip per person, one share of the price for 2 adults', durationMinutes: 1710, stops: 1, layovers: ['11 h 05 min in LHR'],
      departCode: 'IAD', arriveCode: 'BLR', departTz: 'A/B', arriveTz: 'C/D', flightNumbers: ['VS56', 'VS300'], bags: { cabin: 1, checked: 1 }, provider: 'Ignav', checkedAt: '2026-12-30T11:59:00.000Z',
      returnLeg: { stops: 0, durationMinutes: 1300, departCode: 'BLR', arriveCode: 'IAD', flightNumbers: ['VS301'] }
    });
    expect(r.content).toContain('USD 900.5 (round trip per person');
    expect(r.content).toContain('; back 21 h 40 min, nonstop');
  });
  it('passes on cabin, nonstop, children and the country', async () => {
    vi.mocked(fetch).mockResolvedValue(answer({ itineraries: [] }));
    await flightSearchTool.execute({ ...round, travelClass: 'BUSINESS', nonStop: true, children: 1, market: 'in' });
    expect(JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]!.body))).toMatchObject({ cabin_class: 'business', max_stops: 0, children: 1, adults: 2, market: 'IN' });
  });
  it('tells no flights from no answer, and never sends the model to web search for a price', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(answer({ itineraries: [] }));
    const none = await flightSearchTool.execute(round);
    expect(none.content).toMatch(/has nothing for these dates.*suggest nearby dates/s);
    vi.mocked(fetch).mockResolvedValueOnce(answer({}, 500));
    const down = await flightSearchTool.execute({ ...round, adults: 1 });
    expect(down.content).toContain('did not answer');
    for (const r of [none, down]) {
      expect(r.content).toMatch(/do not quote/i);
      expect(cardOf(r)).toMatchObject({ offers: [], live: false });
    }
  });
});

it('still gives the link when the fare service hangs, and stops when the person does', async () => {
  vi.stubEnv('IGNAV_API_KEY', 'k');
  vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
  const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => AbortSignal.abort());
  const r = await flightSearchTool.execute(round);
  expect(r.content).toContain('did not answer');
  expect(cardOf(r).searchUrl).toContain('2027-07-07');
  limit.mockRestore();
  await expect(flightSearchTool.execute({ ...round, adults: 5 }, AbortSignal.abort())).rejects.toBeTruthy();
});

describe('fares travellers have seen', () => {
  const ticket = { price: 780, airline: 'AI', flight_number: '104', departure_at: '2027-07-07T10:00:00-04:00', return_at: '2027-07-20T02:00:00+05:30', transfers: 1, duration_to: 1200, duration_back: 1250, link: '/search/x' };
  beforeEach(() => vi.stubEnv('TRAVELPAYOUTS_TOKEN', 't'));

  it('stand in for live fares, marked as not live, for the same dates only', async () => {
    vi.mocked(fetch).mockResolvedValue(answer({ success: true, currency: 'usd', data: [ticket, { ...ticket, price: 500, departure_at: '2027-07-09T10:00:00-04:00' }] }));
    const r = await flightSearchTool.execute(round);
    const card = cardOf(r);
    expect(card.live).toBe(false);
    expect(card.offers).toHaveLength(1);
    expect(card.offers[0]).toMatchObject({ airline: 'Air India', price: 780, covers: 'round trip for one adult, as a traveller has seen it lately', url: 'https://www.aviasales.com/search/x', provider: 'Aviasales' });
    expect(card.offers[0].returnLeg).not.toHaveProperty('stops');
    expect(r.content).toContain('not live');
  });
  it('say nothing about business class', async () => {
    const r = await flightSearchTool.execute({ ...round, travelClass: 'BUSINESS' });
    expect(fetch).not.toHaveBeenCalled();
    expect(cardOf(r).offers).toEqual([]);
  });
  it('are left out when the ticket does not say how long or by whom', () => {
    const f = { price: 1, currency: 'USD', depart: '2027-07-07' };
    expect(seenOffer(f, 'IAD', 'BLR', 'now')).toBeNull();
    expect(seenOffer({ ...f, minutes: 60, stops: 0, airlineCode: 'ZZ' }, 'IAD', 'BLR', 'now')?.airline).toBe('Airline code ZZ');
  });
});
