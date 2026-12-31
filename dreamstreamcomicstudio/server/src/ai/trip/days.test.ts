import { describe, expect, it, vi } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { TripBoardData, TripDay, TripFood, TripLeg, TripOption, TripPlace, TripSight } from '../../../../shared/trip/types.js';
import type { roadTimes } from '../../lib/travel/osrm.js';
import { bestOption } from '../../../../shared/trip/way.js';
import { composeDays, drawRoads, isSafeTitle, planDays, roughDays, type DayDeps } from './days.js';

const src = ['s1'];
const when = (nights: number) => ({ start: '2027-05-10', nights });
const place = (key: string, name: string, lat: number, lng: number, nights: number, more: Partial<TripPlace> = {}): TripPlace => ({ key, name, lat, lng, nights, country: 'Peru', countryCode: 'PE', tz: 'America/Lima', elevationM: 100, ...more });
const HOME: TripPlace = { key: 'home', name: 'Fairfax', lat: 38.85, lng: -77.31, countryCode: 'US', tz: 'America/New_York', elevationM: 110 };
const CUSCO = (nights: number) => place('cusco', 'Cusco', -13.517, -71.978, nights, { elevationM: 3399 });
const LIMA = (nights: number) => place('lima', 'Lima', -12.05, -77.04, nights);
const sight = (key: string, name: string, placeKey: string, lat: number, lng: number, more: Partial<TripSight> = {}): TripSight => ({ key, name, placeKey, lat, lng, minutes: 90, pros: [], cons: [], links: [], src, ...more });
const food = (key: string, placeKey: string, lat: number, lng: number, match: TripFood['match'], more: Partial<TripFood> = {}): TripFood => ({ key, name: `Kitchen ${key}`, placeKey, lat, lng, match, pros: [], cons: [], links: [], src, ...more });
const option = (key: string, mode: TripOption['mode'], minutes?: number, more: Partial<TripOption> = {}): TripOption => ({ key, mode, name: `${mode} ${key}`, ...(minutes ? { minutes, minutesBasis: 'published' } : {}), pros: [], cons: [], links: [], src, ...more });
const leg = (from: string, to: string, options: TripOption[], kind: TripLeg['kind'] = 'main'): TripLeg => ({ key: `leg-${from}-${to}`, from, to, fromName: from, toName: to, kind, options });
const board = (stops: TripPlace[], more: Partial<TripBoardData> = {}, brief: Partial<TripBoardData['brief']> = {}): TripBoardData => ({
  ...sampleTripBoard(), legs: [], sights: [], food: [], stays: [], notes: [], ...more,
  brief: { ...sampleTripBoard().brief, origin: HOME, stops, nights: stops.reduce((a, s) => a + (s.nights ?? 0), 0), diet: [], dietNote: undefined, mustDo: [], avoid: [], interests: [], pace: 'steady', ...brief }
});
const noNet = { signal: new AbortController().signal, roadMs: 0, askMs: 0 } satisfies DayDeps;
const plan = (b: TripBoardData, deps: Partial<DayDeps> = {}) => planDays(b, when(b.brief.nights), { ...noNet, ...deps });
const refs = (d: TripDay, kind: string) => d.items.filter((i) => i.kind === kind).map((i) => i.ref);
/** Sights on a small grid in one town, about 1.1 km apart. */
const grid = (n: number, placeKey = 'lima', lat = -12.05, lng = -77.04): TripSight[] => Array.from({ length: n }, (_, i) => sight(`s${i}`, `Sight ${i}`, placeKey, lat + (i % 5) * 0.01, lng + Math.floor(i / 5) * 0.01));
const everyRefIsReal = (b: TripBoardData, days: TripDay[]) => {
  const keys = new Set([b.legs, b.sights, b.food, b.stays, b.notes].flat().map((x) => x.key));
  for (const d of days) for (const i of d.items) if (i.ref) expect(keys.has(i.ref)).toBe(true);
};

describe('bestOption', () => {
  const l = leg('a', 'b', [option('fly', 'flight', 70), option('train', 'train', 200), option('bus', 'bus', 190), option('car', 'car', 170)]);
  it('counts the hours an airport costs', () => expect(bestOption(l, {})?.key).toBe('bus'));
  it('takes the way they asked for and never one they ruled out', () => {
    expect(bestOption(l, { prefer: ['train'] })?.key).toBe('train');
    expect(bestOption(l, { refuse: ['bus', 'train', 'car'] })?.key).toBe('fly');
    expect(bestOption(l, { refuse: ['bus', 'train', 'car', 'flight'] })).toBeNull();
  });
  it('prefers a way with a known time', () => expect(bestOption(leg('a', 'b', [option('any', 'train'), option('known', 'bus', 400)]), {})?.key).toBe('known'));
});

describe('the shape of the trip', () => {
  it('has a day for every night and the way home, and the nights fall where the brief says', async () => {
    const b = board([LIMA(2), CUSCO(3)], { legs: [leg('home', 'lima', [option('f', 'flight', 480)]), leg('lima', 'cusco', [option('g', 'flight', 80)], 'between')], sights: [...grid(6), ...grid(6, 'cusco', -13.517, -71.978).map((s) => ({ ...s, key: `c${s.key}`, name: `C ${s.name}` }))] });
    const { days, state } = await plan(b);
    expect(state).toBe('ready');
    expect(days.map((d) => d.n)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(days.map((d) => d.placeKey)).toEqual(['lima', 'lima', 'cusco', 'cusco', 'cusco', 'cusco']);
    expect(days.map((d) => d.title)[0]).toBe('Fly to Lima');
    expect(days[2].title).toBe('Fly to Cusco');
    expect(days[5].title).toBe('Home to Fairfax');
    // A long flight leaves room for nothing else; the last day is the journey home, on the same leg back.
    expect(refs(days[0], 'sight')).toEqual([]);
    expect(refs(days[0], 'travel')).toEqual(['leg-home-lima']);
    expect(days[5].items.map((i) => i.kind)).toEqual(['travel']);
    everyRefIsReal(b, days);
  });

  it('gives a short hop an afternoon there and a morning before going home', async () => {
    const b = board([place('york', 'York', 53.96, -1.08, 1, { tz: 'Europe/London' })], { legs: [leg('home', 'york', [option('t', 'train', 115)])], sights: grid(4, 'york', 53.96, -1.08), food: [food('f1', 'york', 53.96, -1.08, 'said')] });
    b.brief.origin = { key: 'home', name: 'London', lat: 51.5, lng: -0.12, tz: 'Europe/London' };
    const { days } = await plan(b);
    expect(days).toHaveLength(2);
    expect(days[0].items.map((i) => i.kind)).toEqual(['travel', 'sight', 'food']);
    expect(days[1].items.map((i) => [i.part, i.kind])).toEqual([['morning', 'sight'], ['afternoon', 'travel']]);
  });

  it('still finds a morning when one night far away is all there is', async () => {
    const b = board([LIMA(1)], { legs: [leg('home', 'lima', [option('f', 'flight', 480)])], sights: grid(3) }, { mustDo: ['Sight 2'] });
    const { days } = await plan(b);
    expect(refs(days[0], 'sight')).toEqual([]);
    expect(refs(days[1], 'sight')).toEqual(['s2']);
  });

  it('passes through a stop without a night there', async () => {
    const b = board([LIMA(3), place('ica', 'Ica', -14.07, -75.73, 0), place('nazca', 'Nazca', -14.83, -74.94, 1)], {
      legs: [leg('lima', 'ica', [option('b', 'bus', 240)], 'between'), leg('ica', 'nazca', [option('c', 'bus', 120)], 'between')], sights: [...grid(4), sight('dunes', 'Dunes', 'ica', -14.08, -75.75)]
    });
    const { days } = await plan(b);
    expect(days).toHaveLength(5);
    expect(days[3].items.map((i) => i.title).slice(0, 3)).toEqual(['Bus to Ica', 'Dunes', 'Bus to Nazca']);
  });

  it('works without a starting place, without sights and without anything at all', async () => {
    const b = board([LIMA(4)]);
    delete b.brief.origin;
    const { days, state, note } = await plan(b);
    expect(state).toBe('partial');
    expect(note).toContain('No sights were found');
    expect(days[0].title).toBe('Arrive in Lima');
    expect(days[1]).toMatchObject({ title: 'Free day in Lima', items: [{ kind: 'free', title: 'Free time in Lima' }] });
    expect(days.flatMap((d) => d.items).some((i) => i.ref)).toBe(false);
  });

  it('spreads few sights over three weeks and repeats none', async () => {
    const b = board([LIMA(11), CUSCO(10)], { sights: [...grid(7), ...grid(4, 'cusco', -13.517, -71.978).map((s) => ({ ...s, key: `c${s.key}` }))], food: Array.from({ length: 9 }, (_, i) => food(`f${i}`, 'lima', -12.05, -77.04, 'all')) });
    const { days } = await plan(b);
    expect(days).toHaveLength(22);
    const seen = days.flatMap((d) => refs(d, 'sight'));
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(11);
    expect(Math.max(...days.map((d) => refs(d, 'sight').length))).toBe(1);
    const meals = days.flatMap((d) => refs(d, 'food'));
    expect(new Set(meals).size).toBe(meals.length);
    expect(days.filter((d) => d.title.startsWith('Free day'))).not.toHaveLength(0);
  });
});

describe('sights', () => {
  const full = (stops: TripPlace[], sights: TripSight[], brief = {}) => board(stops, { legs: [leg('home', 'lima', [option('f', 'flight', 480)])], sights }, brief);
  it('puts what is close together on the same day', async () => {
    const north = [0, 1, 2].map((i) => sight(`n${i}`, `North ${i}`, 'lima', -11.95 + i * 0.002, -77.04));
    const south = [0, 1, 2].map((i) => sight(`z${i}`, `South ${i}`, 'lima', -12.15 + i * 0.002, -77.04));
    const { days } = await plan(full([LIMA(3)], [north[0], south[0], north[1], south[1], north[2], south[2]]));
    expect(days.slice(1, 3).map((d) => new Set(refs(d, 'sight').map((r) => r![0])).size)).toEqual([1, 1]);
    expect(days.slice(1, 3).flatMap((d) => refs(d, 'sight'))).toHaveLength(6);
  });
  it.each([['easy', 2], ['steady', 3], ['full', 4]] as const)('fills an %s day with %i sights', async (pace, n) => {
    const { days } = await plan(full([LIMA(2)], grid(9), { pace }));
    expect(refs(days[1], 'sight')).toHaveLength(n);
    // Never two halves without a break: some before lunch, some after.
    expect(new Set(days[1].items.filter((i) => i.kind === 'sight').map((i) => i.part)).size).toBeGreaterThan(1);
  });
  it('puts a market that is open until two before lunch, not into the afternoon', async () => {
    const two = [sight('boat', 'Boat Tour', 'lima', -12.05, -77.04, { minutes: 120, hours: 'Mo-Su 10:00-16:00' }), sight('hall', 'Market Hall', 'lima', -12.052, -77.04, { minutes: 60, hours: 'Mo-Su 08:00-14:00' })];
    const { days } = await plan(full([LIMA(2)], two));
    const part = (ref: string) => days.flatMap((d) => d.items).find((i) => i.ref === ref)?.part;
    expect(part('hall')).toBe('morning');
    expect(part('boat')).toBe('afternoon');
  });
  it('gives a day trip its own day', async () => {
    const { days } = await plan(full([LIMA(3)], [...grid(3), sight('far', 'Caral', 'lima', -10.89, -77.52, { minutes: 400 })]));
    expect(days.find((d) => refs(d, 'sight').includes('far'))!.items.filter((i) => i.kind === 'sight')).toHaveLength(1);
  });
  it('starts with what they must do and what sells out, and leaves out what they do not want', async () => {
    const sights = [...grid(8), sight('mp', 'Historic Sanctuary of Machu Picchu', 'lima', -12.02, -77.0, { bookAhead: { text: 'Sells out', src } }), sight('zoo', 'City Zoo', 'lima', -12.05, -77.04)];
    const { days } = await plan(full([LIMA(3)], sights, { mustDo: ['See Machu Picchu'], avoid: ['zoo'] }));
    expect(refs(days[1], 'sight')).toContain('mp');
    expect(days[1].items.find((i) => i.ref === 'mp')?.note).toBe('Book this before you go.');
    expect(days.flatMap((d) => refs(d, 'sight'))).not.toContain('zoo');
  });
  it('finds room for a wish even when the days are full, and says when nobody knows of it', async () => {
    const wishes = ['Sight 7', 'Sight 8', 'Sight 9', 'Swim with whales'];
    const { days, gaps } = await plan(full([LIMA(2)], [...grid(10)], { mustDo: wishes, pace: 'easy' }));
    expect(refs(days[1], 'sight')).toHaveLength(2);
    expect(refs(days[1], 'sight').every((r) => ['s7', 's8', 's9'].includes(r!))).toBe(true);
    expect(gaps).toEqual([expect.objectContaining({ section: 'days', text: 'No page with facts was found for "Swim with whales", so it has no day yet.' })]);
    const told = full([LIMA(2)], grid(10), { mustDo: wishes });
    told.gaps = [{ key: 'g', section: 'sights', text: '"Swim with whales" could not be looked up just now.', links: [] }];
    expect((await plan(told)).gaps).toEqual([]);
  });
});

describe('meals', () => {
  const town = (foods: TripFood[], diet: TripBoardData['brief']['diet']) => board([LIMA(2)], { legs: [leg('home', 'lima', [option('f', 'flight', 480)])], sights: grid(2), food: foods }, { diet });
  it('feeds them what they eat before what is next door', async () => {
    const foods = [food('ask', 'lima', -12.05, -77.04, 'ask'), food('all', 'lima', -12.07, -77.05, 'all'), food('marked', 'lima', -12.03, -77.04, 'marked')];
    const { days } = await plan(town(foods, ['vegan']));
    expect(refs(days[1], 'food').sort()).toEqual(['all', 'marked']);
    const plainEater = await plan(town(foods, []));
    expect(refs(plainEater.days[1], 'food')).toContain('ask');
  });
  it('says to ask first when nothing better is known', async () => {
    const { days } = await plan(town([food('ask', 'lima', -12.05, -77.04, 'ask')], ['eggless']));
    expect(days[1].items.find((i) => i.kind === 'food')).toMatchObject({ part: 'midday', note: 'Nothing says it can cook for you: ask first.' });
  });
  it('does not send them to dinner at a lunch place, or across the region', async () => {
    const { days } = await plan(town([food('day', 'lima', -12.05, -77.04, 'all', { hours: 'Mo-Su 11:00-16:00' }), food('far', 'lima', -12.4, -77.04, 'all')], []));
    expect(days[1].items.filter((i) => i.kind === 'food').map((i) => [i.part, i.ref])).toEqual([['midday', 'day']]);
  });
});

describe('arriving', () => {
  const notes = [{ key: 'n-high', topic: 'altitude' as const, text: 'Rest on the first day.', src }];
  const legs = [leg('home', 'cusco', [option('f', 'flight', 780)])];
  it('keeps the first day at a height light, and gives the sourced tip once', async () => {
    const { days } = await plan(board([CUSCO(4)], { legs, notes, sights: grid(9, 'cusco', -13.517, -71.978) }));
    expect(days[1].items[0]).toMatchObject({ kind: 'free', note: 'Kept light: Cusco is 3,399 m up.' });
    expect(days[1].items[1]).toMatchObject({ kind: 'tip', ref: 'n-high', note: 'Rest on the first day.' });
    expect(refs(days[1], 'sight')).toHaveLength(1);
    expect(refs(days[2], 'sight')).toHaveLength(3);
    expect(days.flatMap((d) => d.items).filter((i) => i.kind === 'tip')).toHaveLength(1);
  });
  it('gives no tip of its own', async () => {
    const { days } = await plan(board([CUSCO(4)], { legs, sights: grid(9, 'cusco', -13.517, -71.978) }));
    expect(days.flatMap((d) => d.items).some((i) => i.kind === 'tip')).toBe(false);
  });
  it('does not spend the only full day resting', async () => {
    const { days } = await plan(board([CUSCO(2)], { legs, sights: grid(9, 'cusco', -13.517, -71.978) }));
    expect(refs(days[1], 'sight')).toHaveLength(2);
    expect(days[1].items.some((i) => i.kind === 'free')).toBe(false);
  });
  it('rests after a big change of clock, but not for people already used to the height', async () => {
    const tokyo = place('tokyo', 'Tokyo', 35.68, 139.76, 4, { tz: 'Asia/Tokyo' });
    const { days } = await plan(board([tokyo], { sights: grid(9, 'tokyo', 35.68, 139.76) }));
    expect(days[1].items[0].note).toBe('Kept light: the clock there is 13 hours ahead.');
    const local = board([CUSCO(4)], { sights: grid(9, 'cusco', -13.517, -71.978) });
    local.brief.origin = place('home', 'Puno', -15.84, -70.02, 0, { elevationM: 3827 });
    expect((await plan(local)).days.flatMap((d) => d.items).some((i) => i.title === 'Rest after the journey')).toBe(false);
  });
});

describe('ruled out', () => {
  it('goes another way when they refuse to fly, and says so when there is none', async () => {
    const legs = [leg('home', 'lima', [option('f', 'flight', 480)]), leg('lima', 'cusco', [option('g', 'flight', 80), option('bus', 'bus', 1300)], 'between')];
    const { days, gaps } = await plan(board([LIMA(2), CUSCO(2)], { legs, sights: grid(3) }, { refuse: ['flight'] }));
    expect(days[2].items[0]).toMatchObject({ title: 'Bus to Cusco', note: 'bus bus, 21 h 40 min' });
    expect(days[0].items[0]).toEqual({ key: 'day-1-1', part: 'morning', kind: 'travel', title: 'Travel to Lima' });
    expect(gaps.map((g) => g.text)).toContain('The only ways found from Fairfax to Lima are ones you ruled out (flight).');
    expect(gaps.every((g) => g.links.length > 0)).toBe(true);
  });
});

describe('road times', () => {
  const b = () => board([LIMA(2)], { sights: [sight('a', 'A', 'lima', -12.05, -77.04), sight('b', 'B', 'lima', -12.055, -77.04), sight('c', 'C', 'lima', -12.12, -77.04)] });
  it('shows a measured time only, on foot when it is near', async () => {
    const roads = vi.fn(async (mode: string, pairs: unknown[]) => pairs.map(() => (mode === 'walk' ? { minutes: 7, km: 0.6, offKm: 0 } : { minutes: 18, km: 9.1, offKm: 0.1 }))) as unknown as typeof roadTimes;
    const { days, note } = await plan(b(), { roads, roadMs: 500 });
    expect(days[1].items.map((i) => i.hop?.mode)).toEqual([undefined, 'walk', 'car']);
    expect(days[1].items[2].hop).toEqual({ mode: 'car', minutes: 18, km: 9.1 });
    expect(note).toContain('OpenStreetMap');
    // One request each way of moving, however many days.
    expect(roads).toHaveBeenCalledTimes(2);
  });
  it('shows none for a road that ends short of the place, or a server that does not answer', async () => {
    const short = vi.fn(async (_: string, pairs: unknown[]) => pairs.map(() => ({ minutes: 9, km: 3, offKm: 2.4 }))) as unknown as typeof roadTimes;
    expect((await plan(b(), { roads: short, roadMs: 500 })).days[1].items.some((i) => i.hop)).toBe(false);
    const started = Date.now();
    const never = (() => new Promise(() => undefined)) as unknown as typeof roadTimes;
    const { days, note } = await plan(b(), { roads: never, roadMs: 40 });
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(days[1].items.some((i) => i.hop)).toBe(false);
    expect(note).not.toContain('OpenStreetMap');
  });
});

describe('the model that names the days', () => {
  const b = () => board([LIMA(2)], { sights: [sight('a', 'Larco Museum', 'lima', -12.05, -77.04), sight('b', 'Plaza Mayor', 'lima', -12.055, -77.04), sight('c', 'Barranco', 'lima', -12.06, -77.04)] });
  const reply = (day: Record<string, unknown>) => ({ ask: vi.fn(async () => JSON.stringify({ days: [{ day: 2, ...day }] })), askMs: 500 });
  it('may change the order and the title', async () => {
    const own = (await plan(b())).days[1];
    const order = [...refs(own, 'sight')].reverse();
    const id: Record<string, string> = Object.fromEntries(refs(own, 'sight').map((r, i) => [r!, `s${i + 1}`]));
    const { days } = await plan(b(), reply({ order: order.map((r) => id[r!]), title: 'Old Lima and Barranco' }));
    expect(refs(days[1], 'sight')).toEqual(order);
    expect(days[1].title).toBe('Old Lima and Barranco');
  });
  it.each([
    ['a sight that is not there', { order: ['s1', 's2', 's9'], title: 'Lima' }],
    ['a missing sight', { order: ['s1', 's2'] }],
    ['the same one twice', { order: ['s1', 's1', 's2'] }],
    ['another shape', { order: 's1', title: 7 }]
  ])('is not followed when it returns %s', async (_, day) => {
    const own = (await plan(b())).days[1];
    expect(refs((await plan(b(), reply(day))).days[1], 'sight')).toEqual(refs(own, 'sight'));
  });
  it('may not write a name, a figure or a fact of its own into a title', () => {
    const names = ['Larco Museum', 'Plaza Mayor', 'Lima'];
    expect(isSafeTitle('Larco Museum and the old town', names)).toBe(true);
    expect(isSafeTitle('Old Lima', names)).toBe(true);
    for (const bad of ['Larco Museum and Huaca Pucllana', 'Miraflores and Lima', 'Lima in 3 hours', 'A lovely day', 'Lima!', 'Lima — old town', 'See https://x.y Lima']) expect(isSafeTitle(bad, names)).toBe(false);
  });
  it('is not waited for', async () => {
    const never = vi.fn(() => new Promise<string | null>(() => undefined));
    const { days } = await plan(b(), { ask: never, askMs: 30 });
    expect(days[1].title).toBe((await plan(b())).days[1].title);
  });
});

describe('the roads on the map', () => {
  const b = () => board([LIMA(3)], { sights: grid(6) });
  const measured: typeof roadTimes = async (_m, pairs) => pairs.map(() => ({ minutes: 12, km: 1.2, offKm: 0 }));
  const signal = new AbortController().signal;
  it('draws only the ways that are in the plan, and asks once for places near each other', async () => {
    const { days } = await plan(b(), { roads: measured, roadMs: 500 });
    const hops = days.flatMap((d) => d.items).filter((i) => i.hop).length;
    expect(hops).toBeGreaterThan(1);
    const lines = vi.fn(async (_m: string, points: { lat: number; lng: number }[]) => points.slice(1).map((p, i): [number, number][] => [[points[i].lat, points[i].lng], [p.lat, p.lng]]));
    const drawn = await drawRoads(days, b(), lines, signal);
    expect(drawn.flatMap((d) => d.items).filter((i) => i.hop?.path).length).toBe(hops);
    expect(lines.mock.calls.length).toBeLessThanOrEqual(2);
    const spots = new Map(b().sights.map((s) => [s.key, s]));
    for (const d of drawn) {
      d.items.forEach((i, n) => {
        if (!i.hop?.path) return;
        const [from, to] = [spots.get(d.items[n - 1].ref!)!, spots.get(i.ref!)!];
        expect([i.hop.path[0], i.hop.path[i.hop.path.length - 1]]).toEqual([[from.lat, from.lng], [to.lat, to.lng]]);
      });
    }
  });
  it('leaves the plan as it is when no line comes, or not in time', async () => {
    const { days } = await plan(b(), { roads: measured, roadMs: 500 });
    expect(await drawRoads(days, b(), async (_m, p) => p.slice(1).map(() => null), signal)).toEqual(days);
    expect(await drawRoads(days, b(), async () => { throw new Error('down'); }, signal)).toEqual(days);
    expect(await drawRoads(days, b(), () => new Promise(() => undefined), AbortSignal.timeout(20))).toEqual(days);
  });
  it('has a first order at once, with the same days as the plan', async () => {
    const rough = roughDays(b(), when(3));
    const { days } = await plan(b());
    expect(rough.map((d) => d.items.map((i) => i.ref))).toEqual(days.map((d) => d.items.map((i) => i.ref)));
  });
});

describe('speed and safety', () => {
  it('composes a long, crowded trip in well under a fifth of a second', () => {
    const b = board([LIMA(20), CUSCO(20), place('puno', 'Puno', -15.84, -70.02, 20)], {
      sights: ['lima', 'cusco', 'puno'].flatMap((k, i) => grid(40, k, -12 - i, -77 + i).map((s) => ({ ...s, key: `${k}-${s.key}` }))),
      food: ['lima', 'cusco', 'puno'].flatMap((k, i) => Array.from({ length: 40 }, (_, n) => food(`${k}-f${n}`, k, -12 - i + n * 0.001, -77 + i, 'said')))
    }, { pace: 'full' });
    // Processor time, and the best of a few: other work on this machine is not what is measured.
    const took = Array.from({ length: 5 }, () => {
      const started = process.cpuUsage();
      composeDays(b, when(60));
      return process.cpuUsage(started).user / 1000;
    });
    expect(Math.min(...took)).toBeLessThan(200);
  });
  it('plans the sample trip with real items only', async () => {
    const b = sampleTripBoard();
    const { days } = await plan(b);
    expect(days).toHaveLength(7);
    everyRefIsReal(b, days);
    expect(days.flatMap((d) => refs(d, 'sight')).sort()).toEqual(['sight-1', 'sight-2', 'sight-3']);
  });
});

describe('the clock and the airport', () => {
  const HANOI = (nights: number) => place('hanoi', 'Hanoi', 21.03, 105.85, nights, { tz: 'Asia/Bangkok', countryCode: 'VN', country: 'Vietnam' });
  const STAY = { key: 'st', name: 'Inn', placeKey: 'hanoi', lat: 21.03, lng: 105.85, pros: [], cons: [], links: [], src };
  const fly = (to: string, minutes?: number) => ({ legs: [leg('home', to, [option('f', 'flight', minutes)])] });

  it('has the room from the day before when they land before dawn', async () => {
    const flight = (arrives: string) => ({ legs: [leg('home', 'hanoi', [option('f', 'flight', 1200, { departs: '2027-05-10T20:00', arrives })])] });
    const { days } = await plan(board([HANOI(4)], { ...flight('2027-05-11T03:00'), stays: [STAY], sights: grid(6, 'hanoi', 21.03, 105.85) }));
    expect(days[1].items[0]).toMatchObject({ kind: 'stay', note: expect.stringContaining('You land before dawn, so you need the room from day 1.') });
    const later = await plan(board([HANOI(4)], { ...flight('2027-05-11T07:00'), stays: [STAY], sights: grid(6, 'hanoi', 21.03, 105.85) }));
    expect(later.days[1].items[0]).toMatchObject({ kind: 'stay', note: expect.stringContaining('so you need the room from day 2.') });
  });
  it('keeps the bed of a town they land in before dawn on the day they move on', async () => {
    const HUE = place('hue', 'Hue', 16.46, 107.59, 3, { tz: 'Asia/Bangkok', countryCode: 'VN', country: 'Vietnam' });
    const flight = (arrives: string) => ({ legs: [leg('home', 'hanoi', [option('f', 'flight', 1200, { departs: '2027-05-10T20:00', arrives })])], stays: [STAY] });
    const night = await plan(board([HANOI(1), HUE], flight('2027-05-11T01:20')));
    expect(night.days[1].items[0]).toMatchObject({ kind: 'stay', ref: 'st', note: expect.stringContaining('You land before dawn, so you need the room from day 1.') });
    expect(night.days[1].items[1]).toMatchObject({ kind: 'travel', title: expect.stringContaining('Hue') });
    expect(night.gaps.filter((g) => g.key === 'gap-night-hanoi')).toEqual([]);
    // Down after breakfast, that night was in the air.
    const day = await plan(board([HANOI(1), HUE], flight('2027-05-11T08:20')));
    expect(day.days.flatMap((d) => refs(d, 'stay'))).toEqual([]);
    expect(day.gaps.find((g) => g.key === 'gap-night-hanoi')?.text).toContain('the night there is spent on the way');
  });
  it('puts the room and the first look around on the day they land', async () => {
    const { days } = await plan(board([HANOI(4)], { ...fly('hanoi'), stays: [STAY], sights: grid(6, 'hanoi', 21.03, 105.85) }));
    expect(refs(days[0], 'stay')).toEqual([]);
    expect(days[0].items[0].note).toContain('By the clock you land at least a day after you left.');
    expect(days[1].items[0]).toMatchObject({ kind: 'stay', ref: 'st', note: expect.stringContaining('so you need the room from day 2.') });
    expect(days[1].items[1]).toMatchObject({ kind: 'free', title: 'Rest after the journey' });
    // Going home the clock runs the other way.
    expect(days[4].items[0].note).not.toContain('next day');
  });
  it('says from when on they land the next day, and leaves a short clock change alone', async () => {
    const LONDON = place('london', 'London', 51.5, -0.12, 3, { tz: 'Europe/London', countryCode: 'GB', country: 'United Kingdom' });
    const first = async (b: TripBoardData) => (await plan(b)).days[0].items[0].note;
    expect(await first(board([LONDON], fly('london', 450)))).toBe('flight f, 7 h 30 min. Leave after 11:30 and you land the next day, local time.');
    expect(await first(board([LIMA(3)], fly('lima', 440)))).toBe('flight f, 7 h 20 min');
  });
  it('crosses the date line without a day of rest for one hour of difference', async () => {
    const AUCKLAND: TripPlace = { ...HOME, key: 'home', name: 'Auckland', lat: -36.85, lng: 174.76, countryCode: 'NZ', tz: 'Pacific/Auckland' };
    const HONOLULU = place('honolulu', 'Honolulu', 21.3, -157.86, 4, { tz: 'Pacific/Honolulu', countryCode: 'US', country: 'United States' });
    const { days } = await plan(board([HONOLULU], { ...fly('honolulu', 510), sights: grid(4, 'honolulu', 21.3, -157.86) }, { origin: AUCKLAND }));
    expect(days[0].items[0].note).toContain('By the clock you land before you left.');
    expect(days.flatMap((d) => d.items).some((i) => i.title === 'Rest after the journey')).toBe(false);
    expect(days[4].items[0].note).toContain('By the clock you land at least a day after you left.');
  });
  it('does not fly to an island that has no airport', async () => {
    const airport = { iata: 'JTR', name: 'Santorini International Airport', km: 56 };
    const ISLAND = place('folegandros', 'Folegandros', 36.63, 24.92, 3, { tz: 'Europe/Athens', countryCode: 'GR', country: 'Greece', airport });
    const { days } = await plan(board([ISLAND], fly('folegandros', 240), { origin: { ...HOME, name: 'London', lat: 51.5, lng: -0.12, tz: 'Europe/London' } }));
    expect(days[0].title).toBe('Travel to Folegandros by way of Santorini Island');
    expect(days[0].items[0].note).toContain('Santorini International Airport (JTR) is about 56 km from Folegandros in a straight line, so there is a second journey after the flight.');
    expect(days[3].items[0].note).toContain('plan the way there first');
  });
});

describe('a food rule in their own words', () => {
  const ask = food('ask', 'lima', -12.05, -77.04, 'ask', { matchWhy: 'Nothing says whether it can keep to "severe peanut allergy". Ask first.' });
  const b = (kitchens: TripFood[]) => board([LIMA(2)], { legs: [leg('home', 'lima', [option('f', 'flight', 480)])], sights: grid(2), food: kitchens }, { diet: [], dietNote: 'severe peanut allergy' });
  it('is a rule in the plan too: ask first, and the kitchen that can before the one next door', async () => {
    const { days } = await plan(b([ask]));
    expect(days[1].items.find((i) => i.kind === 'food')).toMatchObject({ note: 'Nothing says it can cook for you: ask first.' });
    const both = await plan(b([ask, food('said', 'lima', -12.055, -77.04, 'said')]));
    expect(refs(both.days[1], 'food')[0]).toBe('said');
  });
  it('nobody is sent to a kitchen that a page says cooks with what they leave out', async () => {
    const nuts = food('nuts', 'lima', -12.05, -77.04, 'ask', { matchWhy: 'OpenStreetMap lists vegetarian dishes. A page says it cooks with peanut. Ask first.' });
    const { days } = await plan(b([nuts, ask]));
    expect(days.flatMap((d) => refs(d, 'food'))).toEqual(['ask']);
  });
  it('a kitchen that has to confirm says so on the day', async () => {
    const { days } = await plan(b([food('halal', 'lima', -12.05, -77.04, 'marked', { matchWhy: 'OpenStreetMap: diet:halal=yes. Confirm with the kitchen before you order.' })]));
    expect(days[1].items.find((i) => i.kind === 'food')?.note).toBe('Confirm with the kitchen before you order.');
  });
});

describe('the clock on the ticket', () => {
  const LONDON: TripPlace = { key: 'home', name: 'London', lat: 51.5, lng: -0.12, countryCode: 'GB', tz: 'Europe/London' };
  const LISBON = (nights: number, more: Partial<TripPlace> = {}) => place('lisbon', 'Lisbon', 38.72, -9.14, nights, { tz: 'Europe/Lisbon', countryCode: 'PT', country: 'Portugal', ...more });
  const spots = (n = 9) => grid(n, 'lisbon', 38.72, -9.14);
  const eats = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((k) => food(k, 'lisbon', 38.72, -9.14, 'said'));
  const fly = (key: string, departs: string, arrives: string, minutes: number) => option(key, 'flight', minutes, { departs, arrives });
  const trip = (out: TripOption, back: TripOption, nights = 3, origin = LONDON) =>
    plan(board([LISBON(nights)], { legs: [leg('home', 'lisbon', [out]), leg('lisbon', 'home', [back])], sights: spots(), food: eats, stays: [{ key: 'st', name: 'Inn', placeKey: 'lisbon', lat: 38.72, lng: -9.14, pros: [], cons: [], links: [], src }] }, { origin }));
  const noonBack = fly('back', '2027-05-13T14:00', '2027-05-13T16:50', 170);

  it('plans nothing in town before they are there', async () => {
    const late = (await trip(fly('out', '2027-05-10T19:30', '2027-05-10T22:15', 165), noonBack)).days[0];
    expect(late.items.map((i) => [i.part, i.kind])).toEqual([['evening', 'travel'], ['evening', 'stay']]);
    const evening = (await trip(fly('out', '2027-05-10T15:30', '2027-05-10T18:15', 165), noonBack)).days[0];
    expect(evening.items.map((i) => i.kind)).toEqual(['travel', 'stay', 'food']);
    const early = (await trip(fly('out', '2027-05-10T07:30', '2027-05-10T10:15', 165), noonBack)).days[0];
    expect(early.items.map((i) => i.kind)).toEqual(['travel', 'stay', 'food', 'sight', 'food']);
  });
  it('plans nothing on the morning of an early flight home, and uses the day before a late one', async () => {
    const out = fly('out', '2027-05-10T09:00', '2027-05-10T11:45', 165);
    const last = async (departs: string, arrives: string) => (await trip(out, fly('back', departs, arrives, 170))).days[3].items.map((i) => [i.part, i.kind]);
    expect(await last('2027-05-13T06:30', '2027-05-13T09:20')).toEqual([['morning', 'travel']]);
    expect(await last('2027-05-13T12:30', '2027-05-13T15:20')).toEqual([['midday', 'travel']]);
    expect(await last('2027-05-13T15:30', '2027-05-13T18:20')).toEqual([['morning', 'sight'], ['afternoon', 'travel']]);
    expect(await last('2027-05-13T21:00', '2027-05-13T23:50')).toEqual([['morning', 'sight'], ['midday', 'food'], ['evening', 'travel']]);
  });
  it('knows a night flight by its times, also a short one', async () => {
    const LA: TripPlace = { key: 'home', name: 'Los Angeles', lat: 34.05, lng: -118.24, countryCode: 'US', tz: 'America/Los_Angeles' };
    const NY = place('lisbon', 'New York', 40.71, -74.0, 3, { tz: 'America/New_York', countryCode: 'US', country: 'United States' });
    const b = board([NY], { legs: [leg('home', 'lisbon', [fly('out', '2027-05-10T22:30', '2027-05-11T06:50', 320)])], sights: grid(6, 'lisbon', 40.71, -74.0), stays: [{ key: 'st', name: 'Inn', placeKey: 'lisbon', lat: 40.71, lng: -74, pros: [], cons: [], links: [], src }] }, { origin: LA });
    const { days } = await plan(b);
    expect(refs(days[0], 'stay')).toEqual([]);
    expect(days[0].items[0].note).toContain('You land the next day, local time.');
    expect(days[1].items[0]).toMatchObject({ kind: 'stay', ref: 'st' });
    expect(refs(days[1], 'sight')).toHaveLength(1);
  });
  it('gives no sight and no lunch before a flight that lands in the evening of the next day', async () => {
    const NYC: TripPlace = { ...HOME, name: 'New York', lat: 40.7, lng: -74 };
    const { days } = await trip(fly('out', '2027-05-10T21:00', '2027-05-11T19:15', 1035), noonBack, 4, NYC);
    expect(days[1].items.map((i) => [i.part, i.kind])).toEqual([['evening', 'stay'], ['evening', 'food']]);
    expect(refs(days[2], 'sight').length).toBeGreaterThan(0);
  });
  it('counts two days in the air when the ticket says so', async () => {
    const LA: TripPlace = { key: 'home', name: 'Los Angeles', lat: 34.05, lng: -118.24, countryCode: 'US', tz: 'America/Los_Angeles' };
    const SYDNEY = place('lisbon', 'Sydney', -33.87, 151.21, 5, { tz: 'Australia/Sydney', countryCode: 'AU', country: 'Australia' });
    const b = board([SYDNEY], { legs: [leg('home', 'lisbon', [fly('out', '2027-05-10T22:30', '2027-05-12T06:30', 900)])], sights: grid(8, 'lisbon', -33.87, 151.21), stays: [{ key: 'st', name: 'Inn', placeKey: 'lisbon', lat: -33.87, lng: 151.21, pros: [], cons: [], links: [], src }] }, { origin: LA });
    const { days } = await plan(b);
    expect(days[1]).toMatchObject({ title: 'On the way to Sydney', items: [{ kind: 'travel', title: 'On the way to Sydney' }] });
    expect(days[2].items[0]).toMatchObject({ kind: 'stay', note: expect.stringContaining('so you need the room from day 3.') });
  });
  it('says so when they land after the only night there', async () => {
    const NYC: TripPlace = { ...HOME, name: 'New York', lat: 40.7, lng: -74 };
    const b = board([LISBON(1), place('porto', 'Porto', 41.15, -8.61, 2, { tz: 'Europe/Lisbon' })], {
      legs: [leg('home', 'lisbon', [fly('out', '2027-05-10T18:30', '2027-05-11T06:15', 405)]), leg('lisbon', 'porto', [option('t', 'train', 180)], 'between')], stays: [{ key: 'st', name: 'Inn', placeKey: 'lisbon', lat: 38.72, lng: -9.14, pros: [], cons: [], links: [], src }]
    }, { origin: NYC });
    const { days, gaps } = await plan(b);
    expect(refs(days[0], 'stay')).toEqual([]);
    expect(gaps.map((g) => g.text)).toContain('You land in Lisbon on the day you move on, so the night there is spent on the way. Add a night, or leave it out.');
  });
  it('does not read the ticket of another date', async () => {
    const { days } = await trip(fly('out', '2027-06-10T19:30', '2027-06-10T22:15', 165), noonBack);
    expect(refs(days[0], 'sight')).toHaveLength(1);
  });
});

describe('closed days', () => {
  // 8 May 2027 is a Saturday.
  const NEAR: TripPlace = { key: 'home', name: 'London', lat: 51.5, lng: -0.12, countryCode: 'GB', tz: 'Europe/London' };
  const from = (b: TripBoardData, start: string) => planDays({ ...b, brief: { ...b.brief, origin: NEAR } }, { start, nights: b.brief.nights }, noNet);
  const LISBON = (nights: number) => place('lisbon', 'Lisbon', 38.72, -9.14, nights, { tz: 'Europe/Lisbon', countryCode: 'PT', country: 'Portugal' });
  const at = (key: string, name: string, hours?: string, more: Partial<TripSight> = {}) => sight(key, name, 'lisbon', 38.72, -9.14, { ...(hours ? { hours } : {}), ...more });
  const dayOf = (days: TripDay[], ref: string) => days.find((d) => refs(d, 'sight').includes(ref))?.n;

  it('puts a museum on a day it is open, whichever comes first', async () => {
    const b = board([LISBON(3)], { sights: [at('a', 'Alfama'), at('b', 'Belem'), at('c', 'Chiado'), at('d', 'Dock'), at('e', 'Estrela'), at('f', 'Museum F', 'Tu-Su 10:00-18:00')] });
    // Saturday arrives, Sunday and Monday are whole days: the museum is shut on Monday.
    expect(dayOf((await from(b, '2027-05-08')).days, 'f')).toBe(2);
    // From Sunday on, Monday is the first whole day.
    expect(dayOf((await from(b, '2027-05-09')).days, 'f')).toBe(3);
    // Two that are shut on different days change places.
    b.sights = [at('m', 'Monday Market', 'Mo 08:00-16:00'), ...b.sights.filter((s) => s.key !== 'e')];
    const { days } = await from(b, '2027-05-08');
    expect([dayOf(days, 'm'), dayOf(days, 'f')]).toEqual([3, 2]);
  });
  it('keeps the rule when days are drawn closer together', async () => {
    const north = (k: string, hours?: string) => sight(k, `North ${k}`, 'lisbon', 38.82, -9.14, hours ? { hours } : {});
    const south = (k: string, hours?: string) => sight(k, `South ${k}`, 'lisbon', 38.68, -9.14, hours ? { hours } : {});
    const b = board([LISBON(3)], { sights: [north('n1'), south('z1'), north('n2', 'Tu-Su 10:00-18:00'), south('z2', 'Tu-Su 10:00-18:00'), north('n3'), south('z3')] });
    const { days } = await from(b, '2027-05-08');
    expect(refs(days[2], 'sight')).not.toContain('n2');
    expect(refs(days[2], 'sight')).not.toContain('z2');
  });
  it('leaves out what is shut on every day there, and says so when they asked for it', async () => {
    const b = board([LISBON(2)], { sights: [at('t', 'Tile Museum', 'We-Sa 10:00-18:00'), at('a', 'Alfama')] }, { mustDo: ['Tile Museum'] });
    const { days, gaps } = await from(b, '2027-05-09');
    expect(days.flatMap((d) => refs(d, 'sight'))).toEqual(['a']);
    expect(gaps[0]).toMatchObject({ section: 'days', placeKey: 'lisbon', text: 'Tile Museum is closed whenever you could go, so it has no day. Its hours are We-Sa 10:00-18:00. Other dates may fit it.' });
    expect(gaps[0].links.length).toBeGreaterThan(0);
  });
  it('counts a public holiday the hours name', async () => {
    const b = board([LISBON(3)], { sights: [at('a', 'Alfama'), at('f', 'Museum F', 'Mo-Su 10:00-18:00; PH off')], events: [{ key: 'h', name: 'National day', kind: 'holiday', from: '2027-05-09', to: '2027-05-09', src }] });
    expect(dayOf((await from(b, '2027-05-08')).days, 'f')).toBe(3);
  });
  it('goes to a morning market in the morning and to a late one in the evening', async () => {
    const b = board([LISBON(2)], { sights: [at('late', 'Night market', 'Mo-Su 18:00-23:00'), at('mid', 'Square'), at('early', 'Fish market', 'Mo-Su 06:00-12:00')] });
    const { days } = await from(b, '2027-05-08');
    expect(days[1].items.filter((i) => i.kind === 'sight').map((i) => [i.ref, i.part])).toEqual([['early', 'morning'], ['mid', 'afternoon'], ['late', 'evening']]);
  });
  it('eats where the kitchen is open that day', async () => {
    const b = board([LISBON(3)], { sights: [at('a', 'Alfama')], food: [food('shut', 'lisbon', 38.72, -9.14, 'all', { hours: 'Tu-Su 12:00-22:00' }), food('open', 'lisbon', 38.75, -9.14, 'said', { hours: 'Mo-Su 12:00-22:00' })] }, { diet: ['vegan'] });
    const sunday = await from(b, '2027-05-08');
    expect(refs(sunday.days[1], 'food')).toEqual(['shut', 'open']);
    const monday = await from(b, '2027-05-09');
    expect(refs(monday.days[1], 'food')).toEqual(['open']);
    expect(refs(monday.days[2], 'food')).toEqual(['shut']);
  });
  it('a kitchen that opens at eight serves dinner', async () => {
    const b = board([LISBON(2)], { food: [food('late', 'lisbon', 38.72, -9.14, 'said', { hours: 'Mo-Su 20:00-23:30' })] });
    expect((await from(b, '2027-05-08')).days[1].items.find((i) => i.kind === 'food')).toMatchObject({ part: 'evening', ref: 'late' });
  });
});

describe('the way home from another town', () => {
  const NYC: TripPlace = { ...HOME, name: 'New York', lat: 40.7, lng: -74 };
  const AC = place('ac', 'Aguas Calientes', -13.155, -72.525, 1, { elevationM: 2040 });
  const TO_AC = leg('cusco', 'ac', [option('t', 'train', 215, { price: { low: 70, currency: 'USD', per: 'person', basis: 'published', src } })], 'between');
  const b = (back: Partial<TripOption>) => board([CUSCO(4), AC], { legs: [leg('home', 'cusco', [option('f', 'flight', 780)]), leg('cusco', 'home', [option('r', 'flight', 800, back)]), TO_AC, { ...TO_AC, key: 'leg-ac-cusco', from: 'ac', to: 'cusco' }] }, { origin: NYC });
  it('goes back to the town the flight leaves from first', async () => {
    const { days, gaps } = await plan(b({}));
    expect(days[5].items.map((i) => [i.kind, i.title, i.ref])).toEqual([['travel', 'Train to Cusco', 'leg-ac-cusco'], ['travel', 'Fly to New York', 'leg-cusco-home']]);
    expect(days[5].title).toBe('Home to New York');
    expect(gaps).toEqual([]);
  });
  it('says when that journey is too long for the flight', async () => {
    const { gaps } = await plan(b({ departs: '2027-05-15T09:30', arrives: '2027-05-15T23:50' }));
    expect(gaps[0]).toMatchObject({ section: 'days', text: 'The flight home leaves Cusco at 9:30, and Aguas Calientes is 3 h 35 min away. Sleep in Cusco the night before, or take a later flight.' });
    expect(gaps[0].links.length).toBeGreaterThan(0);
    const late = await plan(b({ departs: '2027-05-15T21:30', arrives: '2027-05-16T11:50' }));
    expect(late.gaps).toEqual([]);
  });
});

describe('a boat nobody sells for that day', () => {
  it('is only taken when there is no other way, and the day says so', async () => {
    const guide = option('g', 'ferry', 60, { offSale: true });
    expect(bestOption(leg('a', 'b', [guide, option('c', 'ferry', 300)]), {})?.key).toBe('c');
    const b = board([LIMA(2), place('isla', 'Isla', -12.3, -77.2, 1)], { legs: [leg('lima', 'isla', [guide], 'between')] });
    delete b.brief.origin;
    expect((await plan(b)).days[2].items[0].note).toBe('ferry g, 1 h. No sailing is on sale for this day: ask before you count on it.');
  });
});
