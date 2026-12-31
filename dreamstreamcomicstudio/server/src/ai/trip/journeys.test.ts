// Trips where a journey takes a night: on the way there, between two towns, or on the last day but one. The plan, the
// links and the words for the chat all have to put them in the same town on the same day.
import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { TripBoardData, TripDay, TripLeg, TripOption, TripPlace, TripSight, TripStay } from '../../../../shared/trip/types.js';
import { addDays, onTheirWays, plannedDays, stopWhen } from '../../../../shared/trip/when.js';
import { composeDays, planDays, waysHome, type DayDeps } from './days.js';
import { dayOfStop } from './links.js';
import { sanitizeTripContext, tripContextLines } from './tripContext.js';

const START = '2027-05-10';
const src = ['s1'];
const place = (key: string, name: string, lat: number, lng: number, tz: string, nights: number): TripPlace => ({ key, name, lat, lng, nights, tz, country: name, countryCode: 'XX', elevationM: 20 });
const LONDON = place('home', 'London', 51.5, -0.12, 'Europe/London', 0);
const LYON = (nights: number) => place('lyon', 'Lyon', 45.76, 4.84, 'Europe/Paris', nights);
const BARCELONA = (nights: number) => place('barcelona', 'Barcelona', 41.39, 2.17, 'Europe/Madrid', nights);
const BANGKOK = (nights: number) => place('bangkok', 'Bangkok', 13.75, 100.5, 'Asia/Bangkok', nights);
const SYDNEY = (nights: number) => place('sydney', 'Sydney', -33.87, 151.21, 'Australia/Sydney', nights);
const option = (key: string, mode: TripOption['mode'], minutes: number, times: [string, string] | [] = []): TripOption => ({ key, mode, name: `${mode} ${key}`, minutes, minutesBasis: 'published', ...(times[0] ? { departs: times[0], arrives: times[1] } : {}), pros: [], cons: [], links: [], src });
const leg = (from: string, to: string, ...options: TripOption[]): TripLeg => ({ key: `leg-${from}-${to}`, from, to, fromName: from, toName: to, kind: from === 'home' || to === 'home' ? 'main' : 'between', options });
const sights = (s: TripPlace, n = 5): TripSight[] => Array.from({ length: n }, (_, i) => ({ key: `${s.key}-${i}`, name: `${s.name} ${i}`, placeKey: s.key, lat: s.lat + i * 0.01, lng: s.lng, minutes: 60, pros: [], cons: [], links: [], src }));
const stay = (s: TripPlace): TripStay => ({ key: `inn-${s.key}`, name: `Inn ${s.name}`, placeKey: s.key, lat: s.lat, lng: s.lng, pros: [], cons: [], links: [], src });
const board = (stops: TripPlace[], legs: TripLeg[], origin = LONDON): TripBoardData => ({
  ...sampleTripBoard(), legs, sights: stops.flatMap((s) => sights(s)), food: [], notes: [], gaps: [], stays: stops.map(stay),
  brief: { ...sampleTripBoard().brief, origin, stops, nights: stops.reduce((n, s) => n + (s.nights ?? 0), 0), start: START, diet: [], dietNote: undefined, mustDo: [], interests: [], pace: 'steady' }
});
const quiet = { signal: new AbortController().signal, roadMs: 0, askMs: 0 } satisfies DayDeps;
const plan = async (b: TripBoardData) => (await planDays(b, { start: START, nights: b.brief.nights }, quiet)).days;
const kinds = (d: TripDay) => d.items.map((i) => i.kind);
const day = (n: number, clock: string) => `${addDays(START, n - 1)}T${clock}`;

describe('a night that is spent on the way', () => {
  it('leaves no day to plan while they are in the air', async () => {
    // Two nights, both of them in the air: day 2 is over the ocean, and day 3 is the way home.
    const b = board([SYDNEY(2)], [leg('home', 'sydney', option('f', 'flight', 1320, [day(1, '22:00'), day(3, '06:30')]))]);
    const days = await plan(b);
    expect(days[1].items.map((i) => [i.kind, i.title])).toEqual([['travel', 'On the way to Sydney']]);
    // The same with a second town after it: nobody sees a sight of the first one from the plane.
    const two = await plan(board([SYDNEY(2), BANGKOK(2)], [leg('home', 'sydney', option('f', 'flight', 1320, [day(1, '22:00'), day(3, '06:30')])), leg('sydney', 'bangkok', option('g', 'flight', 560, [day(3, '15:00'), day(3, '21:20')]))]));
    expect(kinds(two[1])).toEqual(['travel']);
    expect(two[2].items.filter((i) => i.kind === 'travel').map((i) => i.title)).toEqual(['Fly to Bangkok']);
  });

  it('between two towns takes the morning of the next one with it', async () => {
    const b = board([LYON(2), BANGKOK(3)], [leg('home', 'lyon', option('f', 'flight', 100, [day(1, '08:00'), day(1, '10:40')])), leg('lyon', 'bangkok', option('g', 'flight', 700, [day(3, '20:00'), day(4, '12:40')]))]);
    const days = await plan(b);
    expect(days[2].items.map((i) => i.title)).toContain('Fly to Bangkok');
    // Nothing of Bangkok on the day they leave, and the room there on the day they land.
    expect(days[2].items.some((i) => i.ref?.includes('bangkok-') || i.ref === 'inn-bangkok')).toBe(false);
    expect(days[3].items.find((i) => i.ref === 'inn-bangkok')).toMatchObject({ kind: 'stay', note: expect.stringContaining('so you need the room from day 4.') });
  });

  it('may be the only night of the last town, and the plan says so', async () => {
    const trip = (...home: [string, string]) => board([LYON(2), BANGKOK(1)], [
      leg('home', 'lyon', option('f', 'flight', 100, [day(1, '08:00'), day(1, '10:40')])), leg('lyon', 'bangkok', option('g', 'flight', 700, [day(3, '20:00'), day(4, '12:40')])), leg('bangkok', 'home', option('h', 'flight', 760, home))
    ]);
    const made = (b: TripBoardData) => planDays(b, { start: START, nights: 3 }, quiet);
    const late = await made(trip(day(4, '23:00'), day(5, '05:40')));
    expect(late.days.flatMap((d) => d.items).some((i) => i.ref === 'inn-bangkok')).toBe(false);
    expect(late.gaps.map((g) => g.text)).toEqual(['You land in Bangkok on the day you go home, so the night there is spent on the way. Add a night, or leave it out.']);
    // The flight home has gone when they land.
    const early = await made(trip(day(4, '09:00'), day(4, '15:40')));
    expect(early.gaps.map((g) => g.text).join(' ')).toMatch(/way on from Bangkok with flight h leaves at 9:00 .* you get there at 12:40/);
    // The card has no night there either.
    const { brief, legs } = trip(day(4, '23:00'), day(5, '05:40'));
    expect(stopWhen(brief, 'bangkok', onTheirWays({ brief, legs }, { start: START, nights: 3 }).when).nights).toBe(0);
  });

  it('is where the plan and the card agree, on every length of the trip', async () => {
    const b = board([LYON(2), BANGKOK(3)], [leg('home', 'lyon', option('f', 'flight', 100, [day(1, '08:00'), day(1, '10:40')])), leg('lyon', 'bangkok', option('g', 'flight', 700, [day(3, '20:00'), day(4, '01:20')]))]);
    b.days = await plan(b);
    for (const nights of [3, 5, 8, 12]) {
      const { when } = onTheirWays(b, { start: START, nights });
      const beds = plannedDays(b, when).days.flatMap((d) => d.items.filter((i) => i.ref === 'inn-bangkok').map(() => d.n));
      expect(beds.length, `${nights} nights`).toBeLessThanOrEqual(1);
      if (beds.length) expect(addDays(START, beds[0] - 1), `${nights} nights`).toBe(stopWhen(b.brief, 'bangkok', when).start);
    }
  });
});

describe('a trip that ends where it began', () => {
  it('needs no way home after the last journey', () => {
    const b = board([LYON(2), { ...LONDON, key: 'london', nights: 0 }], [leg('home', 'lyon', option('f', 'flight', 100)), leg('lyon', 'london', option('t', 'train', 300))]);
    expect(waysHome(b)).toEqual([]);
    const travels = composeDays(b, { start: START, nights: 2 }).days.flatMap((d) => d.blocks.filter((x) => x.is === 'travel'));
    expect(travels).toHaveLength(2);
  });
});

describe('a town they only pass through', () => {
  const through = (on: [string, string]) => board([LYON(2), BARCELONA(0), { ...BANGKOK(2) }], [
    leg('home', 'lyon', option('f', 'flight', 100, [day(1, '08:00'), day(1, '10:40')])), leg('lyon', 'barcelona', option('t', 'train', 300, [day(3, '08:00'), day(3, '13:00')])), leg('barcelona', 'bangkok', option('g', 'flight', 800, on))
  ]);
  const seen = (days: TripDay[]) => days.flatMap((d) => d.items.filter((i) => i.ref?.startsWith('barcelona-')));
  it('is looked at only while they are in it', async () => {
    expect(seen(await plan(through([day(3, '23:00'), day(4, '18:20')]))).length).toBeGreaterThan(0);
    // An hour and a half between the train and the airport is no visit.
    expect(seen(await plan(through([day(3, '16:00'), day(4, '11:20')])))).toEqual([]);
  });
  it('does not hide from which day the next town is', () => {
    const { brief } = through([day(3, '23:00'), day(4, '18:20')]);
    expect(dayOfStop(brief, 2)).toBe(2);
    expect(dayOfStop({ stops: brief.stops.map(({ nights: _n, ...s }) => s) }, 2)).toBeNull();
  });
});

describe('what the chat is told of the nights', () => {
  const said = (air?: object) => {
    const { tripId, brief } = sampleTripBoard();
    const stops = brief.stops.map((s, i) => ({ ...s, nights: i ? 3 : 1 }));
    return tripContextLines(sanitizeTripContext({ tripId, brief: { ...brief, stops, nights: 4 }, when: { start: '2027-06-28', nights: 5 }, ...(air ? { air } : {}) })!).split('\n').filter((l) => /^- (?:Stops|Dates)/.test(l)).join('\n');
  };
  it('is what the board shows: a night in the air is in no room', () => {
    expect(said()).toContain('Lisbon, Portugal (1 night); Porto, Portugal (4 nights)');
    expect(said({ lands: 1, early: true })).toMatch(/Lisbon, Portugal \(2 nights\); Porto, Portugal \(3 nights\)/);
    expect(said({ lands: 1 })).toMatch(/5 nights, 1 of them on the way and in no room/);
  });
  it('takes no nights but whole ones, and none for a town that is not on the trip', () => {
    const { tripId, brief } = sampleTripBoard();
    const air = (raw: unknown) => sanitizeTripContext({ tripId, brief, air: raw })!.air;
    expect(air({ lands: 1, early: 'yes', more: 1, onward: { porto: { lands: 1, early: true }, faro: { lands: 1 }, lisbon: { lands: 1 } } })).toEqual({ lands: 1, onward: { porto: { lands: 1, early: true } } });
    expect([air({ lands: 9 }), air({ lands: '1' }), air('x'), air({ onward: { __proto__: { lands: 1 } } })]).toEqual([undefined, undefined, undefined, undefined]);
  });
});
