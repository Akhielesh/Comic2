// @vitest-environment node
// One day out: where the stops are, when they are open, the ways between them, and what does not fit. Only the wire is
// stubbed. Shapes: Nominatim /search (jsonv2 with extratags) and OSRM table and route answers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ItineraryArtifact } from '../../../../apiTypes.js';
import { __resetHostPace } from '../../lib/hostPace.js';
import { __resetOsrm } from '../../lib/travel/osrm.js';
import { __resetPictures } from '../../lib/travel/wikimediaPhotos.js';
import { askedStop, bestRow, planDayTool } from './dayPlan.js';
import { __resetGeocode } from './geocode.js';

const row = (name: string, lat: number, lon: number, tags: Record<string, string> = {}, addresstype = 'tourism') => ({
  lat: String(lat), lon: String(lon), name, display_name: `${name}, Lisbon, Portugal`, addresstype, address: { country_code: 'pt', country: 'Portugal' }, extratags: tags
});
const MAP: Record<string, unknown[]> = {
  'Tile Museum, Lisbon': [row('Tile Museum', 38.7247, -9.1137, { opening_hours: 'Tu-Su 10:00-18:00', website: 'https://example.com/tiles' })],
  'Riverside Lunch, Lisbon': [row('Riverside Lunch', 38.712, -9.13, { opening_hours: 'Mo-Su 12:00-15:00' }, 'amenity')],
  'Castle, Lisbon': [row('Castle', 41.1, -8.6), row('Castle', 38.7139, -9.1335)]
};
let asked: URL[] = [];
beforeEach(() => {
  __resetGeocode();
  __resetHostPace();
  __resetOsrm();
  __resetPictures();
  asked = [];
  vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 400 });
  vi.stubGlobal('fetch', vi.fn(async (input: unknown) => {
    const url = new URL(String(input));
    asked.push(url);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.hostname === 'nominatim.openstreetmap.org') return json(MAP[url.searchParams.get('q') ?? ''] ?? []);
    if (url.pathname.includes('/routed-foot/route/')) {
      const points = url.pathname.split('/driving/')[1].split(';').map((p) => p.split(',').map(Number));
      return json({ code: 'Ok', routes: [{ distance: 1800, duration: 1500, geometry: { coordinates: points } }], waypoints: points.map((location) => ({ location })) });
    }
    return new Response('no', { status: 503 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what was asked for', () => {
  it('keeps only what was said', () => {
    expect(askedStop({ name: ' Tile  Museum ', kind: 'castle', time: '9:30 am', minutes: 0, booked: 'yes', cost: -4, url: 'javascript:1' })).toEqual({ name: 'Tile Museum', time: '09:30' });
    expect(askedStop({ name: 'Boat', mode: 'ferry', depart: '10:05', arrive: '10:45', booked: false })).toEqual({ name: 'Boat', time: '10:05', booked: false, transport: { mode: 'ferry', depart: '10:05', arrive: '10:45' } });
    expect(askedStop({ time: '09:00' })).toBeNull();
  });
  it('takes a place near the town, and never the town itself', () => {
    const lisbon = { lat: 38.72, lng: -9.14 };
    expect(bestRow(MAP['Castle, Lisbon'] as never, lisbon)?.lat).toBe('38.7139');
    expect(bestRow([row('Lisbon', 38.72, -9.14, {}, 'city')] as never, lisbon)).toBeNull();
  });
});

describe('plan_day', () => {
  it('looks the stops up and says what clashes', async () => {
    const out = await planDayTool.execute({
      place: 'Lisbon, Portugal', date: '2030-10-21', // a Monday
      stops: [{ name: 'Tile Museum', time: '10:00', minutes: 90 }, { name: 'Riverside Lunch', kind: 'food', time: '11:40', booked: true }, { name: 'Nowhere Bar', time: '20:00' }]
    });
    const data = out.artifacts![0].data as ItineraryArtifact;
    expect(data).toMatchObject({ destination: 'Lisbon, Portugal', tz: 'Europe/Lisbon', startDate: '2030-10-21', source: { name: 'OpenStreetMap' } });
    const [museum, lunch, bar] = data.days[0].stops;
    expect(museum).toMatchObject({ lat: 38.7247, hours: 'Tu-Su 10:00-18:00', url: 'https://example.com/tiles' });
    expect(lunch.way).toMatchObject({ mode: 'walk', minutes: 25, km: 1.8 });
    expect(bar.lat).toBeUndefined();
    expect(data.weather).toBeUndefined();
    expect(out.content).toContain('1. 10:00 Tile Museum; closed; PROBLEM: CLOSED that day');
    expect(out.content).toMatch(/2\. 11:40 Riverside Lunch; 25 min on foot from the stop before; open 12:00 to 15:00; PROBLEM: 15 min too little to get there \(the way takes 25 min\)/);
    expect(out.content).toContain('Not on the map under these names: Nowhere Bar');
    expect(out.content).toContain('No forecast reaches that day.');
  });
  it('names the list a public holiday comes from, and only on such a day', async () => {
    const stops = [{ name: 'Castle', time: '10:00' }];
    const holiday = await planDayTool.execute({ place: 'Lisbon, Portugal', date: '2029-12-25', stops });
    expect((holiday.artifacts![0].data as ItineraryArtifact).days[0].holiday).toBe('Christmas Day');
    expect(holiday.citations).toContainEqual({ url: 'https://github.com/commenthol/date-holidays', title: 'Public holidays: date-holidays, CC BY-SA 4.0' });
    const ordinary = await planDayTool.execute({ place: 'Lisbon, Portugal', date: '2029-12-27', stops });
    expect(ordinary.citations?.map((c) => c.url)).toEqual(['https://www.openstreetmap.org/copyright']);
  });
  it('does not say a place is missing when the map could not be asked', async () => {
    vi.mocked(fetch).mockImplementation(async () => new Response('busy', { status: 503 }));
    const out = await planDayTool.execute({ place: 'Lisbon, Portugal', stops: [{ name: 'Tile Museum' }] });
    expect(out.content).toContain('Not looked up, the map service is busy: Tile Museum');
    expect((out.artifacts![0].data as ItineraryArtifact).days[0].stops[0]).toEqual({ name: 'Tile Museum' });
  });
  it('asks for a town and a stop before it looks anything up', async () => {
    expect(await planDayTool.execute({ place: 'Lisbon', stops: [] })).toMatchObject({ failure: 'input' });
    expect(asked).toEqual([]);
  });
});
