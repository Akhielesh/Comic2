// @vitest-environment node
// Shapes: transport.opendata.ch /v1/stationboard; Entur geocoder and Journey Planner v3 (OpenTripPlanner transmodel
// schema); TfL /StopPoint/Search, /StopPoint/{id} and /StopPoint/{id}/Arrivals.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DepartureBoardArtifact } from '../../../../apiTypes.js';

const web = vi.hoisted(() => ({ readOfficial: vi.fn() }));
vi.mock('./officialAnswer.js', () => web);
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetDepartures, chDeparture, fewStops, goesTo, londonDeparture, nextOut, noDeparture, transitDeparturesTool } from './departures.js';
import { __resetGeocode } from './geocode.js';

const NOW = Date.parse('2026-06-10T12:00:00Z');
let answer: (url: URL) => unknown;
let urls: URL[];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  __resetProviderUsage();
  __resetDepartures();
  __resetGeocode();
  urls = [];
  web.readOfficial.mockReset().mockResolvedValue({ content: 'read' });
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    urls.push(url);
    const body = answer(url);
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const boardOf = (out: { artifacts?: { data: unknown }[] }) => out.artifacts![0].data as DepartureBoardArtifact;
const ch = (departure: string, o: object = {}) => ({ stop: { departure, delay: null, platform: '7', prognosis: { departure: null, platform: null } }, category: 'IC', number: '5', to: 'Sample End', operator: 'SBB', ...o });

describe('reading one departure', () => {
  it('Switzerland: names lines as the signs do, and tells a late train and a changed platform', () => {
    expect(chDeparture(ch('2026-06-10T14:06:00+0200'))).toEqual({ line: 'IC 5', mode: 'train', to: 'Sample End', planned: '2026-06-10T12:06:00.000Z', platform: '7', operator: 'SBB' });
    expect(chDeparture(ch('2026-06-10T14:06:00+0200', { category: 'S', number: '12', stop: { departure: '2026-06-10T14:06:00+0200', delay: 4, platform: '7', prognosis: { platform: '9' } } }))).toMatchObject({ line: 'S12', expected: '2026-06-10T12:10:00.000Z', platform: '9', moved: true });
    expect(chDeparture(ch('2026-06-10T14:06:00+0200', { category: 'B', number: '31' }))).toMatchObject({ line: '31', mode: 'bus' });
  });
  it('Norway: an expected time only when it is reported', () => {
    const call = { realtime: false, aimedDepartureTime: '2026-06-10T14:20:00+02:00', expectedDepartureTime: '2026-06-10T14:20:00+02:00', quay: { publicCode: '4' }, scheduledQuay: { publicCode: '3' }, destinationDisplay: { frontText: 'Sample By' }, serviceJourney: { journeyPattern: { line: { publicCode: 'L1', transportMode: 'rail', operator: { name: 'Vy' } } } } };
    expect(noDeparture(call)).toEqual({ line: 'L1', mode: 'train', to: 'Sample By', planned: '2026-06-10T12:20:00.000Z', platform: '4', moved: true, operator: 'Vy' });
    expect(noDeparture({ ...call, realtime: true, cancellation: true })).toMatchObject({ expected: '2026-06-10T12:20:00.000Z', cancelled: true });
  });
  it('London: the platform out of the sign, and no planned time, for it gives none', () => {
    expect(londonDeparture({ lineName: 'Victoria', modeName: 'tube', platformName: 'Northbound - Platform 5', destinationName: 'Sample Park Underground Station', expectedArrival: '2026-06-10T12:03:00Z' })).toEqual({ line: 'Victoria', mode: 'metro', to: 'Sample Park', expected: '2026-06-10T12:03:00.000Z', platform: '5' });
    expect(londonDeparture({ lineName: '24', modeName: 'bus', platformName: 'null', destinationName: 'Sample Green', expectedArrival: '2026-06-10T12:03:00Z' })).not.toHaveProperty('platform');
  });
  it('nextOut drops what has left, by the expected time', () => {
    const d = (planned: string, expected?: string) => ({ line: '1', mode: 'bus' as const, to: 'x', planned, ...(expected ? { expected } : {}) });
    expect(nextOut([d('2026-06-10T12:30:00Z'), d('2026-06-10T11:50:00Z', '2026-06-10T12:05:00Z'), d('2026-06-10T11:50:00Z')], NOW).map((x) => x.expected ?? x.planned)).toEqual(['2026-06-10T12:05:00Z', '2026-06-10T12:30:00Z']);
  });
});

describe('where it calls on the way', () => {
  const pass = (n: number) => [{ station: { name: 'Zürich HB' } }, ...Array.from({ length: n }, (_, i) => ({ station: { name: `Stop ${i + 1}` }, arrival: `2026-06-10T14:${String(10 + i).padStart(2, '0')}:00+0200` })), { station: { name: null } }];
  it('Switzerland: the stops after this one, with their planned arrival', () => {
    expect(chDeparture(ch('2026-06-10T14:06:00+0200', { passList: pass(2) }))!.stops).toEqual([{ name: 'Stop 1', at: '2026-06-10T12:10:00.000Z' }, { name: 'Stop 2', at: '2026-06-10T12:11:00.000Z' }]);
  });
  it('finds a place on the way, and keeps it, the next ones and the last of a long list', () => {
    const d = chDeparture(ch('2026-06-10T14:06:00+0200', { passList: pass(40) }))!;
    expect(goesTo(d, 'stop 33')).toBe(true);
    expect(goesTo(d, 'Olten')).toBe(false);
    const few = fewStops(d, 'Stop 33').stops!.map((s) => s.name);
    expect(few).toHaveLength(12);
    expect(few).toEqual(expect.arrayContaining(['Stop 1', 'Stop 33', 'Stop 40']));
  });
  it('answers "to" with what calls there, and says when', async () => {
    answer = () => ({ station: { name: 'Zürich HB' }, stationboard: [ch('2026-06-10T14:04:00+0200'), ch('2026-06-10T14:06:00+0200', { passList: pass(3) })] });
    const out = await transitDeparturesTool.execute({ station: 'Zürich HB', place: 'Switzerland', to: 'Stop 2' });
    expect(boardOf(out)).toMatchObject({ toward: 'Stop 2', departures: [{ planned: '2026-06-10T12:06:00.000Z' }] });
    expect(out.content).toContain('platform 7, calls at Stop 2 at 14:11');
  });
});

describe('transit_departures', () => {
  it('Switzerland: a board with the time it was read, narrowed to the last stop asked for', async () => {
    answer = () => ({ station: { name: 'Zürich HB' }, stationboard: [ch('2026-06-10T14:06:00+0200'), ch('2026-06-10T14:12:00+0200', { to: 'Genève-Aéroport' })] });
    const out = await transitDeparturesTool.execute({ station: 'Zürich HB', place: 'Switzerland', to: 'Geneve' });
    expect(boardOf(out)).toMatchObject({ station: 'Zürich HB', tz: 'Europe/Zurich', departures: [{ to: 'Genève-Aéroport' }], source: { at: '2026-06-10T12:00:00.000Z' } });
    expect(out.content).toContain('14:12 IC 5 to Genève-Aéroport, platform 7');
    expect(urls.map((u) => u.hostname)).toEqual(['transport.opendata.ch']);
    // Half a minute is one reading, however many ask.
    await transitDeparturesTool.execute({ station: 'Zürich HB', place: 'Switzerland' });
    expect(urls).toHaveLength(1);
  });

  it('says that a service may still call there when no last stop fits', async () => {
    answer = () => ({ station: { name: 'Zürich HB' }, stationboard: [ch('2026-06-10T14:06:00+0200')] });
    const out = await transitDeparturesTool.execute({ station: 'Zürich HB', place: 'Switzerland', to: 'Olten' });
    expect(boardOf(out).departures).toHaveLength(1);
    expect(out.content).toContain('can still call there on the way');
  });

  it('Norway: finds the stop, then its board', async () => {
    answer = (u) =>
      u.pathname.includes('geocoder')
        ? { features: [{ properties: { id: 'NSR:StopPlace:1', label: 'Sample S, Oslo' } }, { properties: { id: 'NSR:StopPlace:2', label: 'Sample torg, Oslo' } }] }
        : { data: { stopPlace: { name: 'Sample S', estimatedCalls: [{ aimedDepartureTime: '2026-06-10T14:20:00+02:00', destinationDisplay: { frontText: 'By' }, serviceJourney: { journeyPattern: { line: { publicCode: 'L1', transportMode: 'rail' } } } }] } } };
    expect(boardOf(await transitDeparturesTool.execute({ station: 'Sample S', place: 'Oslo' }))).toMatchObject({ station: 'Sample S', others: ['Sample torg, Oslo'], departures: [{ line: 'L1' }] });
  });

  it('London: reads the stops inside an interchange, and still answers when one of them does not', async () => {
    answer = (u) => {
      if (u.pathname.includes('/Search/')) return { matches: [{ id: 'HUBXX', name: 'Sample Cross' }] };
      if (u.pathname.endsWith('/HUBXX')) return { children: [{ id: '940A', stopType: 'NaptanMetroStation' }, { id: '910B', stopType: 'NaptanRailStation' }, { id: 'x', stopType: 'NaptanBusCoachStation' }] };
      return u.pathname.includes('940A') ? [{ lineName: 'Victoria', modeName: 'tube', destinationName: 'Sample Park', expectedArrival: '2026-06-10T12:03:00Z' }] : new Response('', { status: 500 });
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const out = await transitDeparturesTool.execute({ station: 'Sample Cross', place: 'London' });
    expect(boardOf(out)).toMatchObject({ station: 'Sample Cross', departures: [{ line: 'Victoria' }], source: { note: expect.stringContaining('Powered by TfL Open Data') } });
  });

  it("anywhere else reads the operator's page instead of guessing", async () => {
    answer = () => ({});
    await transitDeparturesTool.execute({ station: 'Hauptbahnhof', place: 'Munich, Germany' });
    await transitDeparturesTool.execute({ station: 'Hauptbahnhof', place: 'Germany' });
    expect(web.readOfficial.mock.calls.at(-1)![0]).toMatchObject({ hosts: ['bahn.de', 'bahnhof.de'], why: expect.stringContaining('Germany') });
  });

  it('a board that does not answer is not an empty station', async () => {
    answer = () => new Response('', { status: 503 });
    expect(await transitDeparturesTool.execute({ station: 'Zürich HB', place: 'Switzerland' })).toMatchObject({ failure: 'provider', nextStep: { routes: [{ kind: 'retry_tool' }, { kind: 'send' }] } });
    answer = () => ({ station: null, stationboard: [] });
    expect(await transitDeparturesTool.execute({ station: 'Nowhere', place: 'Switzerland' })).toMatchObject({ failure: 'empty' });
  });
});
