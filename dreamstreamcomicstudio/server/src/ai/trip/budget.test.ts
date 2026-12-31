import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../../shared/trip/sample.js';
import type { TripBoardData, TripLeg, TripMonthPrice, TripOption, TripPlace, TripPrice, TripStay } from '../../../../shared/trip/types.js';
import { budgetFor } from '../../../../shared/trip/when.js';
import { composeBudget } from './budget.js';
import { checkBoard } from './check.js';

const src = ['s-osm'];
const price = (low: number, per: TripPrice['per'], more: Partial<TripPrice> = {}): TripPrice => ({ low, currency: 'EUR', per, basis: 'published', src, ...more });
const option = (mode: TripOption['mode'], p?: TripPrice): TripOption => ({ key: mode, mode, name: mode, minutes: 120, minutesBasis: 'published', ...(p ? { price: p } : {}), pros: [], cons: [], links: [], src });
const when = { start: '2027-06-10', nights: 6 };
const base = (more: Partial<TripBoardData> = {}): TripBoardData => ({ ...sampleTripBoard(), ...more });
const line = (b: TripBoardData, key: string) => composeBudget(b, when)?.lines.find((l) => l.key === key);

describe('composeBudget', () => {
  it('counts flights for everyone, in the money of their budget', () => {
    const b = base();
    const budget = composeBudget(b, when)!;
    expect(budget.currency).toBe('USD');
    // The sample's June fare: 890 to 1,030 each, two people.
    expect(line(b, 'flights')).toMatchObject({ low: 1780, high: 2060, basis: 'reported', scales: 'month-flight', how: '2 people, round trip, economy, priced as a return to Lisbon, though you fly home from Porto' });
    expect(line(b, 'flights')!.src).toEqual(['s-fares']);
  });

  it('moves with the slider, and says so when a month has no price', () => {
    const b = base();
    b.budget = composeBudget(b, when);
    const flights = (start: string) => budgetFor(b, { ...when, start })!.lines.find((l) => l.key === 'flights')!;
    expect(flights('2027-04-10').low).toBe(1220);
    b.monthPrices = b.monthPrices.filter((p) => p.month !== '2027-06');
    expect(line(b, 'flights')).toMatchObject({ how: '2 people, round trip, economy, priced as a return to Lisbon, though you fly home from Porto, at July 2027 prices', low: 1920 });
  });

  it('counts the way the plan takes, for the right number of people', () => {
    const b = base({ legs: [{ key: 'l', kind: 'between', from: 'lisbon', to: 'porto', fromName: 'Lisbon', toName: 'Porto', options: [option('train', price(26, 'person', { high: 40 }))] }] });
    expect(line(b, 'way-1')).toMatchObject({ label: 'Lisbon to Porto', scales: 'fixed', how: 'train, 2 people' });
    // 52 euros at 0.87 euros to the dollar, and the rate is one of its sources.
    expect(line(b, 'way-1')!.low).toBeCloseTo(52 / 0.87, 1);
    expect(line(b, 'way-1')!.src).toEqual(['s-osm', 's-fx']);
    b.legs[0].options = [option('taxi', price(300, 'ride'))];
    expect(line(b, 'way-1')!.low).toBeCloseTo(300 / 0.87, 1);
    b.legs[0].options = [option('train')];
    expect(composeBudget(b, when)!.missing).toContain('One journey on the ground without a price');
  });

  it('has no flight line for a trip that goes by train, and calls the turned price an estimate', () => {
    const b = base({ legs: [{ key: 'l', kind: 'main', from: 'home', to: 'lisbon', fromName: 'Chicago', toName: 'Lisbon', options: [option('train', price(90, 'person')), option('flight', price(80, 'person'))] }] });
    b.brief.stops = [b.brief.stops[0]];
    b.brief.refuse = ['flight'];
    const budget = composeBudget(b, when)!;
    expect(budget.lines.map((l) => l.key)).not.toContain('flights');
    expect(budget.lines.filter((l) => l.key.startsWith('way')).map((l) => [l.label, l.basis])).toEqual([['Chicago to Lisbon', 'published'], ['Lisbon to Chicago', 'estimate']]);
    b.legs[0].options[0].price!.covers = 'return ticket';
    expect(composeBudget(b, when)!.lines.filter((l) => l.key.startsWith('way'))).toHaveLength(1);
  });

  it('prices rooms from the board when no month has a price', () => {
    const b = base({ monthPrices: [] });
    b.stays = [
      { key: 'a', name: 'A', placeKey: 'lisbon', price: price(80, 'night'), pros: [], cons: [], links: [], src },
      { key: 'b', name: 'B', placeKey: 'lisbon', price: price(120, 'night', { high: 150, basis: 'reported' }), pros: [], cons: [], links: [], src }
    ];
    // One of the four nights in Lisbon is on the flight there.
    const stays = line(b, 'stays')!;
    expect(stays).toMatchObject({ basis: 'reported', scales: 'nights', how: '3 nights, one room, from the cheapest to the dearest of 2 places on this board' });
    expect([stays.low, stays.high].map(Math.round)).toEqual([Math.round(240 / 0.87), Math.round(450 / 0.87)]);
    expect(composeBudget(b, when)!.missing).toContain('Rooms in Porto');
  });

  it('counts tickets of sights in the plan only, and says how many have none', () => {
    const b = base();
    b.sights = ['a', 'b', 'c'].map((key, i) => ({ key, name: key, placeKey: 'lisbon', pros: [], cons: [], links: [], src, ...(i < 1 || i === 2 ? { price: price(10, 'ticket') } : {}) }));
    b.days = [{ key: 'd', n: 1, title: 't', items: ['a', 'b'].map((ref) => ({ key: ref, part: 'morning' as const, kind: 'sight' as const, ref, title: ref })) }];
    expect(line(b, 'tickets')).toMatchObject({ how: '2 people, 1 sight in the plan', low: Math.round((20 / 0.87) * 100) / 100 });
    expect(composeBudget(b, when)!.missing).toContain('Tickets for 1 more sight without a published price');
    // Nobody pays there, so nothing is missing.
    b.sights[1].pros = [{ text: 'Free to enter', src }];
    expect(composeBudget(b, when)!.missing.join()).not.toMatch(/Tickets/);
  });

  it('gives food only from prices on the board, as an estimate that says how', () => {
    const b = base();
    const kitchen = (key: string, low: number) => ({ key, name: key, placeKey: 'lisbon', match: 'all' as const, price: price(low, 'meal'), pros: [], cons: [], links: [], src });
    b.food = [kitchen('a', 10)];
    expect(line(b, 'food')).toBeUndefined();
    expect(composeBudget(b, when)!.missing).toContain('Food: too few prices were found');
    b.food = [kitchen('a', 10), kitchen('b', 25)];
    expect(line(b, 'food')).toMatchObject({ basis: 'estimate', scales: 'nights', how: '2 people, two meals a day for 6 days, at the prices of 2 places on this board' });
  });

  it('never adds two currencies without a rate', () => {
    const b = base({ rates: [], legs: [{ key: 'l', kind: 'between', from: 'lisbon', to: 'porto', fromName: 'Lisbon', toName: 'Porto', options: [option('train', price(26, 'person'))] }] });
    b.monthPrices = b.monthPrices.filter((p) => p.what === 'flight');
    b.stays = [];
    b.sights = [];
    const budget = composeBudget(b, when)!;
    expect(budget.lines.map((l) => l.key)).toEqual(['flights']);
    expect(budget.missing[0]).toBe('Lisbon to Porto: priced in EUR, and no exchange rate was found');
  });

  it('has nothing to say without a single price', () => {
    const b = base({ legs: [], monthPrices: [], stays: [], food: [], sights: [] });
    expect(composeBudget(b, when)).toBeUndefined();
  });

  it('passes the last check', () => {
    const b = base();
    b.budget = composeBudget(b, when);
    const { board, dropped } = checkBoard(b);
    expect(dropped).toEqual([]);
    expect(board.budget).toEqual(b.budget);
    expect(b.budget!.missing).toContain('Travel insurance');
  });
});

/** One traveller's board with nothing on it but what a test puts there. */
const HOME: TripPlace = { key: 'home', name: 'Chicago', lat: 41.88, lng: -87.63, countryCode: 'US', currency: 'USD' };
const town = (key: string, name: string, nights: number, lat = 38.7, lng = -9.1): TripPlace => ({ key, name, lat, lng, nights, countryCode: 'PT', currency: 'USD' });
const usd = (low: number, per: TripPrice['per'], more: Partial<TripPrice> = {}) => price(low, per, { currency: 'USD', ...more });
const room = (key: string, placeKey: string, p: TripPrice): TripStay => ({ key, name: key, placeKey, price: p, pros: [], cons: [], links: [], src });
const month = (m: string, what: 'flight' | 'stay', p: TripPrice, more: Partial<TripMonthPrice> = {}): TripMonthPrice => ({ ...p, month: m, what, ...more });
const fly = (from: string, to: string, ...options: TripOption[]): TripLeg => ({ key: `leg-${from}-${to}`, kind: 'main', from, to, fromName: from, toName: to, options });
const seat = (key: string, p?: TripPrice): TripOption => ({ ...option('flight', p), key });
const bare = (stops: TripPlace[], start: string, more: Partial<TripBoardData> = {}): { b: TripBoardData; at: { start: string; nights: number } } => {
  const nights = stops.reduce((n, s) => n + s.nights!, 0);
  const b = base({ legs: [], monthPrices: [], stays: [], food: [], sights: [], days: [], rates: [], ...more });
  b.brief = { ...b.brief, origin: HOME, stops, adults: 2, children: undefined, nights, windowFrom: '2027-01-01', windowTo: '2027-12-31', start, budget: undefined };
  return { b, at: { start, nights } };
};
const live = (low: number, when: string, covers = 'round trip, economy, one share of the price for two adults') => usd(low, 'person', { basis: 'live', when, covers });
/** The budget as the server writes it, and the same one as the slider shows it on some dates. */
const both = ({ b, at }: ReturnType<typeof bare>, on = at) => {
  b.budget = composeBudget(b, at);
  return { made: b.budget!, view: budgetFor(b, on)! };
};
const lineOf = (x: { lines: { key: string }[] }, key: string) => x.lines.find((l) => l.key === key);

describe('rooms, each town at its own price', () => {
  const kathmandu = [month('05', 'stay', usd(20, 'night', { high: 40, basis: 'reported', covers: 'an average hotel room in Kathmandu, taxes not stated' }), { placeKey: 'ktm' })];
  const trip = (stays: TripStay[]) => bare([town('ktm', 'Kathmandu', 8, 27.7, 85.3), town('zrh', 'Zurich', 5, 47.4, 8.5)], '2027-05-04', { monthPrices: kathmandu, stays });

  it('never charges the nights of one town at the average of another', () => {
    const x = both(trip([room('z', 'zrh', usd(320, 'night', { basis: 'live', when: '2027-05-12' }))]));
    // Eight nights at 20 to 40, and five at 320.
    for (const s of [x.made, x.view]) expect(lineOf(s, 'stays')).toMatchObject({ low: 1760, high: 1920, basis: 'reported', scales: 'month-stay', how: expect.stringContaining('13 nights, one room: Kathmandu, an average hotel room') });
    expect(x.made.missing.join()).not.toContain('Rooms in');
  });
  it('names the town nobody gave a price for', () => {
    const x = both(trip([]));
    expect(lineOf(x.view, 'stays')).toMatchObject({ low: 160, high: 320 });
    expect(x.made.missing).toContain('Rooms in Zurich');
  });
  it('takes the rooms seen for these nights before the average of a month, and never the average of another month', () => {
    const january = [month('01', 'stay', usd(70, 'night', { basis: 'reported', covers: 'an average hotel room in Lisbon' }), { placeKey: 'lis' })];
    const x = bare([town('lis', 'Lisbon', 3)], '2027-08-10', { monthPrices: january, stays: [room('a', 'lis', usd(210, 'night', { basis: 'live', when: '2027-08-10' }))] });
    const { made, view } = both(x);
    for (const s of [made, view]) expect(lineOf(s, 'stays')).toMatchObject({ low: 630, high: 630, basis: 'live', how: '3 nights, one room, at the one place with a price on this board' });
    // On dates in January the average of January is the better figure; in March the rooms seen in August say so.
    expect(lineOf(both(x, { start: '2027-01-12', nights: 4 }).view, 'stays')).toMatchObject({ low: 280, basis: 'reported' });
    expect(lineOf(both(x, { start: '2027-03-12', nights: 4 }).view, 'stays')).toMatchObject({ low: 840, seenFor: '2027-08-10' });
  });
  it('counts the rooms a group needs, and says how many', () => {
    const people = (adults: number, children: number, covers?: string) => {
      const x = bare([town('lis', 'Lisbon', 4)], '2027-08-10', { stays: [room('a', 'lis', usd(100, 'night', { basis: 'live', when: '2027-08-10', ...(covers ? { covers } : {}) }))] });
      x.b.brief = { ...x.b.brief, adults, children, budget: { amount: 1000, currency: 'USD', per: 'group' } };
      return both(x);
    };
    for (const s of Object.values(people(12, 0))) expect(lineOf(s, 'stays')).toMatchObject({ low: 2400, how: '4 nights, 6 rooms, at the one place with a price on this board' });
    // One room for 400 would have been inside a budget of 1,000.
    expect(people(12, 0).view.limit).toMatchObject({ verdict: 'over' });
    for (const s of Object.values(people(12, 0, 'one room for 3 adults, taxes included'))) expect(lineOf(s, 'stays')).toMatchObject({ low: 1600, how: expect.stringContaining('4 rooms') });
    for (const s of Object.values(people(3, 0, 'a bed in a dorm, taxes not stated'))) expect(lineOf(s, 'stays')).toMatchObject({ low: 1200, how: expect.stringContaining('3 beds') });
    for (const [adults, children] of [[1, 0], [2, 0], [2, 2], [1, 2]]) expect(lineOf(people(adults, children).made, 'stays'), `${adults}+${children}`).toMatchObject({ low: 400, how: expect.stringContaining('one room') });
    expect(people(2, 2).made.missing).toContain('A second room, if you need one');
    expect(people(12, 0).made.missing).not.toContain('A second room, if you need one');
  });
  it('counts every night in its own month', () => {
    const list = [month('2027-06', 'stay', usd(100, 'night', { basis: 'reported' })), month('2027-07', 'stay', usd(200, 'night', { basis: 'reported' }))];
    const { view } = both(bare([town('lis', 'Lisbon', 6)], '2027-06-29', { monthPrices: list }));
    // Two nights in June, four in July.
    expect(lineOf(view, 'stays')).toMatchObject({ low: 1000 });
  });
});

describe('flights, the fare for their dates first', () => {
  const LIS = [town('lis', 'Lisbon', 5)];
  const calendar = [month('2027-05', 'flight', usd(480, 'person', { high: 1500, basis: 'estimate', when: '2027-05', covers: 'round trip, economy; lowest to highest day of the month', how: 'The cheapest day and the dearest day of May 2027.' }))];

  it('is the exact fare on the dates it was asked for, and the month on any other', () => {
    const x = bare(LIS, '2027-05-12', { legs: [fly('home', 'lis', seat('a', live(1040, '2027-05-12')))], monthPrices: calendar });
    const { made, view } = both(x);
    for (const s of [made, view]) expect(lineOf(s, 'flights')).toMatchObject({ label: 'Flights', low: 2080, high: 2080, basis: 'live' });
    expect(lineOf(both(x, { ...x.at, start: '2027-05-20' }).view, 'flights')).toMatchObject({ low: 960, high: 3000, basis: 'estimate' });
    // Another length is another ticket.
    expect(lineOf(both(x, { ...x.at, nights: 7 }).view, 'flights')).toMatchObject({ basis: 'estimate' });
  });
  it('is the fare for these dates also when only another month has a price', () => {
    const x = bare(LIS, '2027-08-10', { legs: [fly('home', 'lis', seat('a', live(1200, '2027-08-10')), seat('b', live(1350, '2027-08-10')))], monthPrices: [month('2027-01', 'flight', usd(350, 'person', { basis: 'reported', covers: 'round trip' }))] });
    expect(lineOf(both(x).made, 'flights')).toMatchObject({ low: 2400, high: 2700, how: expect.stringContaining('from the cheapest to the dearest of 2 fares on this board') });
    const march = lineOf(both(x, { ...x.at, start: '2027-03-10' }).view, 'flights');
    expect(march).toMatchObject({ low: 700, notForMonth: true, how: '2 people, round trip, at January 2027 prices' });
  });
  it('never takes a single for the whole way', () => {
    const jaw = [town('lis', 'Lisbon', 3), town('opo', 'Porto', 3, 41.15, -8.6)];
    const one = (n: number, when: string) => live(n, when, 'one way, economy');
    const x = bare(jaw, '2027-05-12', { legs: [fly('home', 'lis', seat('a', one(320, '2027-05-12'))), fly('opo', 'home', seat('h'))] });
    x.b.brief.budget = { amount: 1000, currency: 'USD', per: 'group' };
    const { made, view } = both(x);
    expect(lineOf(made, 'flights')).toMatchObject({ label: 'Flight there', low: 640 });
    expect(made.missing[0]).toBe('Flight home: no fare was found');
    expect(view.limit!.without).toEqual(['flight home', 'places to stay']);
    x.b.legs[1].options = [seat('h', one(410, '2027-05-18'))];
    const paired = both(x);
    expect(lineOf(paired.made, 'flights')).toMatchObject({ label: 'Flights', low: 1460 });
    expect(paired.made.missing.join()).not.toContain('Flight home');
  });
  it('says when a page does not tell a single from a return', () => {
    const x = bare(LIS, '2027-05-12', { monthPrices: [month('05', 'flight', usd(500, 'person', { basis: 'reported', covers: 'as the page reports it; it does not say one way or round trip' }))] });
    expect(both(x).made.missing[0]).toBe('Flight home, if the fare is for one way: its page does not say');
  });
  it('is a ticket for both its days when it comes home from another town', () => {
    const jaw = [town('lis', 'Lisbon', 3), town('opo', 'Porto', 3, 41.15, -8.6)];
    const x = bare(jaw, '2027-05-12', { legs: [fly('home', 'lis', seat('a', live(900, '2027-05-12', 'there and home from OPO, economy'))), fly('opo', 'home', { ...seat('h'), withOut: true })], monthPrices: calendar });
    expect(lineOf(both(x).view, 'flights')).toMatchObject({ low: 1800, basis: 'live' });
    const longer = lineOf(both(x, { ...x.at, nights: 8 }).view, 'flights');
    expect(longer).toMatchObject({ basis: 'estimate', how: expect.stringContaining('priced as a return to Lisbon, though you fly home from Porto') });
  });
});

describe('the ways between', () => {
  const two = [town('lis', 'Lisbon', 3), town('fnc', 'Funchal', 3, 32.6, -16.9)];
  it('names a flight without a fare', () => {
    const { b, at } = bare(two, '2027-05-12', { legs: [{ ...fly('lis', 'fnc', seat('x')), kind: 'between' }], stays: [room('a', 'lis', usd(80, 'night'))] });
    expect(composeBudget(b, at)!.missing).toContain('Flight from Lisbon to Funchal: no fare was found');
  });
  it('says when a fare was seen for another day', () => {
    const { b, at } = bare(two, '2027-05-12', { legs: [{ ...fly('lis', 'fnc', seat('x', live(90, '2027-05-15', 'one way, economy'))), kind: 'between' }] });
    const seen = (start: string) => (both({ b, at }, { ...at, start }).view.lines.find((l) => l.label === 'Lisbon to Funchal') as { seenFor?: string }).seenFor;
    expect(seen('2027-05-12')).toBeUndefined();
    expect(seen('2027-09-12')).toBe('2027-05-15');
  });
  it('counts the way back to the town the flight home leaves from', () => {
    const train = (from: string, to: string): TripLeg => ({ key: `t-${from}-${to}`, kind: 'between', from, to, fromName: from, toName: to, options: [option('train', usd(70, 'person'))] });
    const stops = [town('cus', 'Cusco', 4, -13.5, -71.97), town('ac', 'Aguas Calientes', 1, -13.15, -72.5)];
    const { b, at } = bare(stops, '2027-05-12', { legs: [fly('home', 'cus', seat('a', live(900, '2027-05-12'))), train('cus', 'ac'), train('ac', 'cus')] });
    const { lines } = composeBudget(b, at)!;
    expect(lines.filter((l) => l.key.startsWith('way')).map((l) => [l.label, l.low])).toEqual([['Cusco to Aguas Calientes', 140], ['Aguas Calientes to Cusco', 140]]);
  });
  it('says for how many days it counts the food on a longer trip', () => {
    const { b, at } = bare(two, '2027-05-12');
    b.food = ['a', 'b'].map((key) => ({ key, name: key, placeKey: 'lis', match: 'all' as const, price: usd(10, 'meal'), pros: [], cons: [], links: [], src }));
    expect(lineOf(both({ b, at }, { ...at, nights: 9 }).view, 'food')).toMatchObject({ low: 360, how: expect.stringContaining('two meals a day for 9 days') });
  });
});
