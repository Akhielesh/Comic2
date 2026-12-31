// The way they go decides on which day they are where, how many nights are paid for and what the trip costs. These are
// trips where one of those three used to be counted by another way than the one on the board.
import { describe, expect, it } from 'vitest';
import { landingHour } from './landing';
import { withoutLent } from './lent';
import { sampleTripBoard } from './sample';
import type { TripBoardData, TripBudgetLine, TripOption, TripPrice } from './types';
import { ticketWith, wayTaken } from './way';
import { bedWhen, endOf, HOME_OPEN, landingOf, landsAfter, legWhen, plannedDays, stopWhen, tripKind, tripView } from './when';

const ON = '2027-06-28';
const at = (nights = 6) => ({ start: ON, nights });
/** The day of the trip a date is: 1 is the day they leave home. */
const dayOf = (day: string): number => Math.round((Date.parse(day) - Date.parse(ON)) / 86_400_000) + 1;
const NONE: ReadonlySet<string> = new Set();
const fare = (low: number, covers = 'round trip', src = 's-live'): TripPrice => ({ low, currency: 'USD', per: 'person', basis: 'live', covers, when: ON, src: [src] });
const way = (key: string, mode: TripOption['mode'], more: Partial<TripOption> = {}): TripOption => ({ key, mode, name: key, pros: [], cons: [], links: [], src: ['s-guide'], ...more });
const line = (key: string, label: string, more: Partial<TripBudgetLine> = {}): TripBudgetLine => ({ key, label, how: '', low: 0, high: 0, basis: 'live', scales: 'fixed', src: ['s-live'], ...more });
const GOOGLE = { key: 's-goo', url: 'https://www.google.com/maps', title: 'Google Maps', site: 'google.com', readAt: '2026-12-30T12:00:00.000Z', credit: 'Google Maps' };
const board = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  b.sources.push(GOOGLE);
  change?.(b);
  return b;
};
const sum = (b: TripBoardData, picks: string[] = [], hidden: string[] = [], when = at()) => tripView(b, when, new Set(picks), new Set(hidden)).budget!;
const says = (v: ReturnType<typeof sum>, key: string) => v.lines.find((l) => l.key === key);

describe('a board that was kept, without what was only lent', () => {
  /** A slow train whose time is lent, and a flight in the evening that lands the next morning. */
  const overnight = () => board((b) => {
    b.brief.origin = { ...b.brief.origin!, name: 'Vienna', lat: 48.21, lng: 16.37, tz: 'Europe/Vienna' };
    b.legs[0].options = [way('rail', 'train', { minutes: 840, src: ['s-goo'] }), { ...b.legs[0].options[1], minutes: 200, departs: `${ON}T21:30`, arrives: '2027-06-29T07:10' }];
  });
  it('lands on the day it landed before', () => {
    const [fresh, kept] = [overnight(), withoutLent(overnight())];
    expect(kept.legs[0].options[0]).toMatchObject({ lent: 'away' });
    expect(landingOf(fresh, ON)).toEqual({ days: 1 });
    expect(landingOf(kept, ON)).toEqual(landingOf(fresh, ON));
    expect(stopWhen(kept.brief, 'lisbon', tripView(kept, at()).when)).toEqual(stopWhen(fresh.brief, 'lisbon', tripView(fresh, at()).when));
  });
  it('goes the way it went, though nothing says any more why', () => {
    const b = board((x) => (x.legs[1].options = [way('coach', 'bus', { minutes: 260, src: ['s-goo'] }), way('rail', 'train', { minutes: 150 })]));
    b.days = [];
    expect(wayTaken(b, b.legs[1])?.key).toBe('rail');
    const kept = withoutLent(b);
    expect(wayTaken(kept, kept.legs[1])?.key).toBe('rail');
  });
  it('knows a short night flight whose clocks are gone', () => {
    const b = board((x) => {
      x.brief.origin = { ...x.brief.origin!, name: 'Porto', lat: 41.15, lng: -8.61, tz: 'Europe/Lisbon' };
      x.legs[0].options = [way('late', 'flight', { minutes: 95, departs: `${ON}T23:20`, arrives: '2027-06-29T00:55', src: ['s-goo'] })];
    });
    expect(landingOf(b, ON)?.days).toBe(1);
    expect(landingOf(withoutLent(b), ON)?.days).toBe(1);
    // A board kept before that day was written down: nobody knows, which is not the same as the same day.
    const { lands: _lands, ...bare } = withoutLent(b).legs[0].options[0];
    expect(landsAfter(bare, b.brief.origin!, b.brief.stops[0], ON)).toBeNull();
  });
  it('does not keep a lent time in the words of the plan', () => {
    const b = board((x) => {
      x.legs[1].options[0].src = ['s-goo'];
      x.days[4].items[0].note = 'Alfa Pendular, 3 h. Leaves from Oriente.';
    });
    expect(withoutLent(b).days[4].items[0].note).toBe('Alfa Pendular. Leaves from Oriente.');
    // A time a page gave stays.
    b.legs[1].options[0].src = ['s-rail'];
    expect(withoutLent(b).days[4].items[0].note).toBe('Alfa Pendular, 3 h. Leaves from Oriente.');
  });
  it('tells two flights of one airline apart by the time in the plan', () => {
    const b = board((x) => {
      x.legs[0].options = [
        way('two', 'flight', { name: 'ITA Airways', minutes: 420, flights: ['AZ1', 'AZ2'], price: fare(180), src: ['s-live'] }),
        way('one', 'flight', { name: 'ITA Airways', minutes: 100, flights: ['AZ9'], price: fare(400), src: ['s-live'] }),
        way('rail', 'train', { minutes: 840, src: ['s-goo'] })
      ];
      x.days[0].items[0].note = 'ITA Airways, 1 h 40 min.';
    });
    const kept = withoutLent(b);
    // Kept before the order of the ways was written down: only the plan says it.
    const old = { ...kept, legs: kept.legs.map(({ order: _order, ...l }) => l) };
    expect(wayTaken(old, old.legs[0])?.key).toBe('one');
  });
});

describe('a night flight between two towns', () => {
  const b = board((x) => (x.legs[1].options = [way('red-eye', 'flight', { minutes: 300, departs: '2027-07-02T22:30', arrives: '2027-07-03T05:30' })]));
  it('takes a night off the town it goes to', () => {
    const { when } = tripView(b, at());
    expect(stopWhen(b.brief, 'porto', when)).toEqual({ start: '2027-07-03', nights: 1 });
    expect(stopWhen(b.brief, 'lisbon', when)).toEqual({ start: '2027-06-29', nights: 3 });
    expect(legWhen(b.brief, b.legs[1], when).start).toBe('2027-07-02');
  });
  it('keeps the bed of that night when it lands before dawn', () => {
    const dawn = structuredClone(b);
    dawn.legs[1].options[0].arrives = '2027-07-03T01:30';
    const { when } = tripView(dawn, at());
    expect(stopWhen(b.brief, 'porto', when).start).toBe('2027-07-03');
    expect(stopWhen(b.brief, 'porto', bedWhen(when))).toEqual({ start: '2027-07-02', nights: 2 });
  });
});

describe('a first town they are two days on the way to', () => {
  const b = board((x) => {
    x.brief.stops = [{ ...x.brief.stops[0], nights: 1 }, { ...x.brief.stops[1], nights: 3 }];
    x.brief.nights = 4;
    x.legs[0].options = [way('long', 'flight', { departs: `${ON}T18:00`, arrives: '2027-06-30T09:00', minutes: 2100 })];
    const go = (n: number, placeKey: string, ref: string, title: string) => ({ key: `d${n}`, n, placeKey, title, items: [{ key: `d${n}-1`, part: 'morning' as const, kind: 'travel' as const, ref, title }] });
    x.days = [go(1, 'lisbon', 'leg-out', 'Fly to Lisbon'), go(2, 'lisbon', 'leg-out', 'On the way to Lisbon'), go(3, 'porto', x.legs[1].key, 'Train to Porto'), { key: 'd4', n: 4, placeKey: 'porto', title: 'Porto', items: [] }, { key: 'd5', n: 5, placeKey: 'porto', title: 'Home', items: [] }];
  });
  const plan = (nights: number) => plannedDays(b, tripView(b, at(nights)).when).days.filter((d) => d.items.some((i) => i.kind === 'travel')).map((d) => `${d.n} ${d.placeKey}: ${d.items.filter((i) => i.kind === 'travel').map((i) => i.title).join(', ')}`);
  it('keeps the days on the way at the beginning of a longer trip, and the way on where the nights of the next town begin', () => {
    const { when } = tripView(b, at(12));
    const go = dayOf(legWhen(b.brief, b.legs[1], when).start);
    expect(go).toBeGreaterThan(3);
    expect(plan(12).slice(0, 3)).toEqual(['1 lisbon: Fly to Lisbon', '2 lisbon: On the way to Lisbon', `${go} porto: Train to Porto`]);
  });
  it('and does not lose the way on when the trip is over on the day they land', () => {
    expect(plan(2)).toEqual(['1 lisbon: Fly to Lisbon', '2 lisbon: On the way to Lisbon', '3 porto: Train to Porto']);
  });
});

describe('the bed in the plan', () => {
  const inn = (placeKey: string) => ({ key: `bed-${placeKey}`, part: 'morning' as const, kind: 'stay' as const, ref: `stay-${placeKey}`, title: 'Inn', note: 'One place to stay here. Pick another and the plan still holds. You land before dawn, so you need the room from day 1.' });
  const dawn = (nights = 1) => board((b) => {
    b.brief.stops = [{ ...b.brief.stops[0], nights }];
    b.brief.nights = nights;
    b.stays = [{ ...b.stays[0], key: 'stay-lisbon' }];
    b.legs = [{ ...b.legs[0], options: [{ ...b.legs[0].options[1], departs: `${ON}T18:05`, arrives: '2027-06-29T01:20' }] }];
    b.days = [{ key: 'd1', n: 1, title: 'Fly', items: [{ key: 'fly', part: 'evening', kind: 'travel', ref: 'leg-out', title: 'Fly to Lisbon' }] }, { key: 'd2', n: 2, placeKey: 'lisbon', title: 'Home', items: [inn('lisbon'), { key: 'home', part: 'evening', kind: 'free', title: 'Home' }] }];
  });
  it('stands on the day they reach it on a longer trip, not on the last one', () => {
    for (const nights of [1, 3, 7]) {
      const b = dawn();
      const { when } = tripView(b, at(nights));
      const beds = plannedDays(b, when).days.flatMap((d) => d.items.filter((i) => i.kind === 'stay').map((i) => ({ n: d.n, note: i.note })));
      expect(beds, `${nights} nights`).toEqual([{ n: 2, note: expect.stringContaining('so you need the room from day 1.') }]);
    }
  });
  it('goes where the flight they picked goes', () => {
    const b = dawn(4);
    b.legs[0].options.push({ ...b.legs[0].options[0], key: 'day-flight', name: 'Day flight', departs: `${ON}T07:00`, arrives: `${ON}T17:40`, src: ['s-fares'] });
    const picks = new Set(['day-flight']);
    const { when } = tripView(b, at(4), picks);
    expect(when.lands).toBeUndefined();
    const [bed, ...more] = plannedDays(b, when, picks).days.flatMap((d) => d.items.filter((i) => i.kind === 'stay').map((i) => ({ n: d.n, note: i.note })));
    expect(more).toEqual([]);
    expect(bed).toEqual({ n: 1, note: 'One place to stay here. Pick another and the plan still holds.' });
  });
});

describe('the ride back to a town they were in before', () => {
  it('is on the last day, when the flight home leaves from there', () => {
    const b = sampleTripBoard();
    const { when } = tripView(b, at());
    expect(legWhen(b.brief, { from: 'porto', to: 'lisbon', kind: 'between' }, when).start).toBe(endOf(when));
    expect(legWhen(b.brief, b.legs[1], when).start).toBe('2027-07-02');
  });
});

describe('the hour they land', () => {
  it('is nobody\'s when they go there by train, however many flights there are', () => {
    const b = board((x) => {
      x.legs[0].options.push(way('rail', 'train', { minutes: 600 }));
      x.legs.push({ key: 'ground-lis', kind: 'local', from: 'Lisbon Airport (LIS)', to: 'lisbon', fromName: 'Lisbon Airport (LIS)', toName: 'Lisbon', options: [] });
    });
    const hour = (picks: string[]) => landingHour(b, b.legs[b.legs.length - 1], at(), new Set(picks), NONE);
    expect(hour(['fly-direct'])).toMatchObject({ at: '2027-06-29T08:15', picked: true });
    expect(hour(['rail'])).toBeNull();
  });
});

describe('what a price is for', () => {
  it('is not known when the page says that it is not', () => {
    expect(tripKind('one way or round trip not stated')).toBeNull();
    expect([tripKind('round trip, economy'), tripKind('one way')]).toEqual(['round', 'one']);
  });
});

describe('the sum goes by the ways they take', () => {
  const lines = (b: TripBoardData, ...more: TripBudgetLine[]) => (b.budget = { currency: 'USD', lines: [line('flights', 'Flights', { low: 1780, high: 2024, scales: 'month-flight' }), ...more], missing: [] });
  const between = () => board((b) => lines(b, line('way-1', 'Lisbon to Porto', { low: 69, high: 103, how: 'Alfa Pendular, one way for 2 people' })));

  it('without the train they put away', () => {
    const b = between();
    expect(says(sum(b), 'way-1')).toMatchObject({ low: 69, high: 103 });
    const bus = says(sum(b, [], ['train']), 'way-1')!;
    expect(bus.low).toBeCloseTo(18 / 0.87, 4);
    expect(bus.how).toContain('Express coach');
    expect(bus.how).not.toContain('Alfa');
    // A drive nobody has a price for is said, not counted at the price of the train.
    const drive = sum(b, [], ['train', 'bus']);
    expect(says(drive, 'way-1')).toMatchObject({ low: 0, high: 0 });
    expect(drive.missing).toContain('Lisbon to Porto by Drive: no price was found');
  });
  it('and says so when nobody knows the rate of its price, or the price was only lent', () => {
    const b = between();
    b.rates = [];
    const bus = sum(b, [], ['train']);
    expect(says(bus, 'way-1')).toMatchObject({ low: 0, high: 0, uncounted: true });
    expect(says(sum(between(), [], ['train']), 'way-1')).not.toHaveProperty('uncounted');
    expect(bus.missing).toEqual(['Lisbon to Porto: priced in EUR, and no exchange rate was found']);
    const coach = between();
    coach.legs[1].options.find((o) => o.key === 'bus')!.src = ['s-goo'];
    coach.legs[1].options.find((o) => o.key === 'bus')!.price!.src = ['s-goo'];
    const kept = withoutLent(coach);
    expect(sum(kept, [], ['train']).missing).toEqual(['Lisbon to Porto by Express coach: its price is not on this board now']);
  });
  it('and knows the first way from the second when they go between two towns twice', () => {
    const b = board((x) => {
      const [out, on, home] = x.legs;
      const [lisbon, porto] = x.brief.stops;
      const again = [{ ...lisbon, key: 'lisbon-2', nights: 1 }, { ...porto, key: 'porto-2', nights: 1 }];
      x.brief.stops = [{ ...lisbon, nights: 2 }, { ...porto, nights: 2 }, ...again];
      const like = (key: string, from: string, to: string, tag: string) => ({ ...on, key, from, to, options: on.options.map((o) => ({ ...o, key: `${o.key}${tag}` })) });
      x.legs = [out, on, { ...like('back', 'porto', 'lisbon-2', '-b'), fromName: 'Porto', toName: 'Lisbon' }, like('third', 'lisbon-2', 'porto-2', '-c'), { ...home, from: 'porto-2' }];
      x.days = [];
      lines(x, line('way-1', 'Lisbon to Porto', { low: 69, high: 103, how: 'Alfa Pendular' }), line('way-3', 'Lisbon to Porto', { low: 69, high: 103, how: 'Alfa Pendular' }));
    });
    const how = (picks: string[], hidden: string[]) => ['way-1', 'way-3'].map((key) => says(sum(b, picks, hidden), key)!.how.split(',')[0]);
    expect([how([], ['train']), how([], ['train-c'])]).toEqual([['Express coach', 'Alfa Pendular'], ['Alfa Pendular', 'Express coach']]);
    expect([how(['bus'], []), how(['bus-c'], [])]).toEqual([['Express coach', 'Alfa Pendular'], ['Alfa Pendular', 'Express coach']]);
  });
  it('without the room they put away', () => {
    const b = board((x) => {
      const room = (key: string, low: number) => ({ ...x.stays[0], key, name: key, price: { low, currency: 'USD', per: 'night' as const, basis: 'live' as const, src: ['s-live'] } });
      x.stays = [room('cheap', 100), room('dear', 300)];
      x.brief.stops = [{ ...x.brief.stops[0], nights: 6 }];
      x.legs = x.legs.slice(0, 1);
      x.budget = { currency: 'USD', lines: [line('stays', 'Places to stay', { low: 500, high: 1500, scales: 'nights' })], missing: [] };
    });
    expect(says(sum(b), 'stays')).toMatchObject({ low: 500, high: 1500 });
    expect(says(sum(b, [], ['cheap']), 'stays')).toMatchObject({ low: 1500, high: 1500 });
  });
  it('names a town without a price for a room as long as they sleep there', () => {
    const b = board((x) => {
      const fly = (key: string, arrives: string) => way(key, 'flight', { departs: `${ON}T07:00`, arrives, price: fare(400) });
      x.brief.stops = [{ ...x.brief.stops[0], nights: 1 }, { ...x.brief.stops[1], nights: 5 }];
      x.legs[0].options = [fly('slow', '2027-06-29T09:00'), fly('quick', `${ON}T18:00`)];
      x.monthPrices = [];
      x.stays = [{ ...x.stays[0], key: 'room', placeKey: 'porto', price: { low: 100, currency: 'USD', per: 'night', basis: 'live', src: ['s-live'] } }];
      x.budget = { currency: 'USD', lines: [line('stays', 'Places to stay', { low: 500, high: 500, scales: 'nights' })], missing: ['Travel insurance'] };
    });
    const of = (x: TripBoardData, picks: string[]) => sum(x, picks).missing;
    expect([of(b, ['slow']), of(b, ['quick'])]).toEqual([['Travel insurance'], ['Rooms in Lisbon', 'Travel insurance']]);
    const abroad = structuredClone(b);
    abroad.stays.push({ ...b.stays[0], key: 'sleep', placeKey: 'lisbon', price: { ...b.stays[0].price!, currency: 'PEN' } });
    const [slow, quick] = ['slow', 'quick'].map((key) => sum(abroad, [key]));
    expect([slow.missing, quick.missing[0]]).toEqual([['Travel insurance'], 'Rooms in Lisbon: priced in PEN, and no exchange rate was found']);
    expect(says(quick, 'stays')).toMatchObject({ low: 500, how: expect.stringMatching(/^5 nights, /) });
    b.budget!.missing = ['Travel insurance', 'Rooms in Lisbon'];
    expect([of(b, ['slow']), of(b, ['quick'])]).toEqual([['Travel insurance'], ['Travel insurance', 'Rooms in Lisbon']]);
  });
  it('names the way they picked and not the one of the plan', () => {
    const picked = says(sum(between(), ['bus']), 'way-1')!;
    expect(picked).toMatchObject({ pick: { names: ['Express coach'] }, how: expect.stringContaining('Express coach') });
    expect(picked.how).not.toContain('Alfa');
  });
  it('has no fare in it for whoever goes there by bus', () => {
    const b = board((x) => {
      x.legs[0].options.push(way('Night coach', 'bus', { minutes: 1200, price: { ...fare(60, 'one way'), when: undefined, basis: 'published' } }));
      x.legs[2].options = [way('Coach home', 'bus', { minutes: 1200, price: { ...fare(70, 'one way'), when: undefined, basis: 'published' } })];
      lines(x);
    });
    const v = sum(b, ['Night coach']);
    expect(v.lines.find((l) => l.label === 'Flights')).toBeUndefined();
    expect(v.lines[0]).toMatchObject({ label: 'Chicago to Lisbon and home', low: 260, high: 260 });
  });
});

describe('half of a return ticket', () => {
  const homeOf = (b: TripBoardData, picks: string[] = [], hidden: string[] = []) => wayTaken(b, b.legs[2], new Set(picks), new Set(hidden));
  const tickets = () => board((b) => {
    b.legs[0].options = [way('out-a', 'flight', { minutes: 500, price: fare(900, 'round trip', 'a'), src: ['a'] }), way('coach', 'bus', { minutes: 900 })];
    b.legs[2].options = [way('home-a', 'flight', { minutes: 500, withOut: true, src: ['a'] })];
    b.budget = { currency: 'USD', lines: [line('flights', 'Flights', { low: 1800, high: 1800, scales: 'month-flight' })], missing: [] };
  });
  it('is no way home for whoever does not fly out on it', () => {
    const b = tickets();
    expect(homeOf(b)?.key).toBe('home-a');
    expect(homeOf(b, ['coach'])).toBeNull();
    expect(sum(b, ['coach']).missing).toContain(HOME_OPEN);
    // Any way that is sold alone is one.
    b.legs[2].options.push(way('coach-home', 'bus', { minutes: 900 }));
    expect(homeOf(b, ['coach'])?.key).toBe('coach-home');
  });
  it('is said in the sum when they picked it beside another ticket', () => {
    const b = tickets();
    b.legs[0].options.push(way('out-b', 'flight', { name: 'Other Air', minutes: 520, price: fare(700, 'round trip', 'b'), src: ['b'] }));
    expect(sum(b, ['out-b', 'home-a']).missing).toContain('The way home by home-a: it is sold only with out-a out, and that price is not in this sum');
    expect(sum(b, ['out-a', 'home-a']).missing).toEqual([]);
  });
  it('gives the flight out they picked the price of the ticket with their way home', () => {
    const b = tickets();
    const twin = (key: string, low: number, src: string) => way(key, 'flight', { name: 'United Airlines', flights: ['UA881'], departs: `${ON}T16:30`, minutes: 500, price: fare(low, 'round trip', src), src: [src] });
    b.legs[0].options = [twin('cheap', 1100, 'a'), twin('dear', 1650, 'b')];
    b.legs[2].options = [way('home-a', 'flight', { withOut: true, minutes: 500, src: ['a'] }), way('home-b', 'flight', { withOut: true, minutes: 500, src: ['b'] })];
    expect(ticketWith(b.legs[0].options[0], [b.legs[2].options[1]], b.legs[0]).key).toBe('dear');
    // The way, the sum and the row all mean that one ticket.
    expect(wayTaken(b, b.legs[0], new Set(['cheap', 'home-b']))?.price?.low).toBe(1650);
    expect(says(sum(b, ['cheap', 'home-b']), 'flights')?.low).toBe(3300);
    expect(wayTaken(b, b.legs[0], new Set(['cheap', 'home-a']))?.price?.low).toBe(1100);
  });
});
