import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../providerUsage.js';
import { __resetFerryhopper, ferries, parseRpc, parseSailings, portFor, portNames } from './ferryhopper.js';

// The event-stream frame and field names are those of a recorded search_trips reply (Piraeus to Santorini) and of
// get_ports, both as kept in the open-source trvl client. Shortened; a few figures changed for the tests.
const sailing = (over: Record<string, unknown> = {}, link = 'https://www.ferryhopper.com/en/booking/results?itinerary=PIR,JTR&dates=20270715&passengers=1') => ({
  segments: [
    {
      departurePort: { name: 'Piraeus, Athens' }, arrivalPort: { name: 'Santorini (Thira)' },
      departureDateTime: '2027-07-15T07:00:00+03:00', arrivalDateTime: '2027-07-15T12:00:00+03:00',
      ownerCompany: { name: 'SEAJETS' }, marketingCompany: { name: 'SEAJETS', iconURL: 'https://images.example/s.png' }, vessel: { name: 'CHAMPION JET 2' },
      accommodations: [{ type: 'SEAT_VIP', expectedPrice: { totalPriceInCents: 13_870 } }, { type: 'SEAT', expectedPrice: { totalPriceInCents: 8_970 } }],
      ...over
    }
  ],
  deepLink: link
});
const frame = (result: unknown) => `event: message\ndata: ${JSON.stringify({ result, jsonrpc: '2.0', id: 1 })}\n\n`;
const trips = (...list: unknown[]) => frame({ content: [{ type: 'text', text: 'Found trips' }], structuredContent: { foundDirectItinerariesForTrip: list } });
const ports = frame({
  structuredContent: {
    ports: [
      { name: 'PIRAEUS, ATHENS', countryName: 'Greece' }, { name: 'SANTORINI (ALL PORTS)', countryName: 'Greece' },
      { name: 'GRAND PORTAGE', countryName: 'United States' }, { name: 'SPLIT', countryName: 'Croatia' }, { name: 'DOVER', countryName: 'United Kingdom' }, { name: 'CALAIS', countryName: 'France' }
    ]
  }
});
const athens = { name: 'Athens', country: 'Greece', countryCode: 'GR', tz: 'Europe/Athens' };
const santorini = { name: 'Santorini', country: 'Greece', countryCode: 'GR', tz: 'Europe/Athens' };

describe('ports', () => {
  it('reads the names a port answers to', () => {
    expect(portNames('SANTA LUCIA (PIAZZALE ROMA), VENICE')).toEqual(['santa lucia', 'piazzale roma', 'venice']);
    expect(portNames('HELSINKI - VUOSAARI')).toEqual(['helsinki', 'vuosaari']);
  });
  it('only takes a place that is a port in its own country', () => {
    const list = [{ name: 'PIRAEUS, ATHENS', country: 'Greece' }, { name: 'GRAND PORTAGE', country: 'United States' }];
    expect(portFor(athens, list)).toBe('Athens');
    expect(portFor({ name: 'Athens', country: 'United States' }, list)).toBeNull();
    expect(portFor({ name: 'Prague', country: 'Czechia' }, list)).toBeNull();
    expect(portFor({ name: 'Athens' }, list)).toBeNull();
  });
});

describe('sailings', () => {
  it('reads operator, clock times, minutes, the cheapest place and the booking link', () => {
    expect(parseSailings(parseRpc(trips(sailing()))!, athens, santorini)).toEqual([
      {
        operator: 'SEAJETS', vessel: 'CHAMPION JET 2', fromPort: 'Piraeus, Athens', toPort: 'Santorini (Thira)',
        departs: '2027-07-15T07:00', arrives: '2027-07-15T12:00', minutes: 300, changes: 0, euros: 89.7,
        link: 'https://www.ferryhopper.com/en/booking/results?itinerary=PIR,JTR&dates=20270715&passengers=1'
      }
    ]);
  });
  it('drops a sailing to another port than the one asked for', () => {
    expect(parseSailings(parseRpc(trips(sailing({ arrivalPort: { name: 'Grand Portage' } })))!, athens, santorini)).toEqual([]);
  });
  it('gives no price where the currency is not surely the euro', () => {
    const [s] = parseSailings(
      parseRpc(trips(sailing({ departurePort: { name: 'Dover' }, arrivalPort: { name: 'Calais' } })))!,
      { name: 'Dover', country: 'United Kingdom', countryCode: 'GB' }, { name: 'Calais', country: 'France', countryCode: 'FR' }
    );
    expect(s.euros).toBeUndefined();
    expect(s.operator).toBe('SEAJETS');
  });
  it('reads a Z as the port\'s own clock', () => {
    const own = { departurePort: { name: 'Dover' }, arrivalPort: { name: 'Calais' }, departureDateTime: '2027-07-15T10:00:00Z', arrivalDateTime: '2027-07-15T12:30:00Z' };
    const dover = { name: 'Dover', countryCode: 'GB', tz: 'Europe/London' };
    const calais = { name: 'Calais', countryCode: 'FR', tz: 'Europe/Paris' };
    expect(parseSailings(parseRpc(trips(sailing(own)))!, dover, calais)[0].minutes).toBe(90);
    // Without the zones the crossing time is unknown, not two and a half hours.
    expect(parseSailings(parseRpc(trips(sailing(own)))!, { ...dover, tz: undefined }, calais)[0].minutes).toBeUndefined();
  });
  it('refuses a booking link to another site', () => {
    expect(parseSailings(parseRpc(trips(sailing({}, 'https://ferryhopper.com.evil.example/x')))!, athens, santorini)[0].link).toBeUndefined();
  });
});

describe('asking Ferryhopper', () => {
  const net = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const asked = () => net.mock.calls.map(([, init]) => JSON.parse(String(init.body)).params);
  beforeEach(() => {
    __resetFerryhopper();
    __resetProviderUsage();
    net.mockReset();
    vi.stubGlobal('fetch', net);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('looks at its port list first and leaves inland places alone', async () => {
    net.mockImplementation(async () => new Response(ports));
    expect(await ferries({ name: 'Prague', country: 'Czechia' }, santorini, '2027-07-15')).toEqual({ state: 'no-port' });
    expect(asked()).toEqual([{ name: 'get_ports', arguments: {} }]);
  });
  it('searches one day between two ports and keeps the ports for the next time', async () => {
    net.mockImplementation(async (_, init) => new Response(String(init.body).includes('get_ports') ? ports : trips(sailing())));
    const a = await ferries(athens, santorini, '2027-07-15');
    expect(a.state === 'ok' && a.sailings).toHaveLength(1);
    await ferries(athens, santorini, '2027-07-16');
    expect(asked().map((p) => p.name)).toEqual(['get_ports', 'search_trips', 'search_trips']);
    expect(asked()[1].arguments).toEqual({ departureLocation: 'Athens', arrivalLocation: 'Santorini', date: '2027-07-15' });
  });
  it('tells "no sailing that day" from "could not ask"', async () => {
    const no = frame({ isError: true, content: [{ type: 'text', text: 'No route found for Athens - Santorini on 2027-01-15' }] });
    net.mockImplementation(async (_, init) => new Response(String(init.body).includes('get_ports') ? ports : no));
    expect(await ferries(athens, santorini, '2027-01-15')).toEqual({ state: 'ok', sailings: [] });
    net.mockImplementation(async () => new Response('busy', { status: 503 }));
    expect(await ferries(athens, santorini, '2027-01-16')).toEqual({ state: 'error' });
  });
});
