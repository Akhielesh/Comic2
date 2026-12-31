import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from '../../../shared/trip/sample';
import type { TripBoardData, TripOption } from '../../../shared/trip/types';
import { addDays, firstWhen, tripView } from '../../../shared/trip/when';
import { formatDay, formatMoney, formatSpan } from './format';
import { bookBy, byStop, datedLink, datedLinks, daysInCountry, doBy, gapHome, gapLinks, gapsAtEnd, gapWhen, inHomeMoney, leadDays, legLinks, legsInOrder, legView, matchWords, moneyScale, passportUntil, sortItems, stopWhen, timeScale, todayHere, withDirections } from './listModel';

const MAY = { start: '2027-05-10', nights: 6 };
const board = (change?: (b: TripBoardData) => void): TripBoardData => {
  const b = sampleTripBoard();
  change?.(b);
  return b;
};
const between = (b: TripBoardData) => b.legs[1];
/** The way out with nothing but a fare for the month: no ticket, no clocks. */
const byMonth = (b: TripBoardData): void => {
  const { departs: _d, arrives: _a, flights: _f, ...one } = b.legs[0].options[0];
  b.legs[0].options = [{ ...one, name: 'One stop, several airlines', price: { low: 680, high: 1100, currency: 'USD', per: 'person', basis: 'reported', covers: 'round trip, economy', src: ['s-fares'] } }];
};
const view = (b: TripBoardData, when = MAY) => tripView(b, when);

describe('which days belong to which stop', () => {
  const { brief } = board();
  it('follows the nights of each stop', () => {
    expect(stopWhen(brief, 'lisbon', MAY)).toEqual({ start: '2027-05-10', nights: 4 });
    expect(stopWhen(brief, 'porto', MAY)).toEqual({ start: '2027-05-14', nights: 2 });
  });
  it('keeps the share when the trip gets longer, and never loses a night', () => {
    for (let nights = 2; nights < 20; nights += 1) {
      const [a, b] = ['lisbon', 'porto'].map((k) => stopWhen(brief, k, { ...MAY, nights }));
      expect(a.nights + b.nights).toBe(nights);
    }
  });
  it('gives a place that is not a stop the whole trip', () => {
    expect(stopWhen(brief, 'sintra', MAY)).toEqual(MAY);
  });
  it('dates a gap by the one stop it names', () => {
    expect(gapWhen(brief, 'No rooms were free in Porto.', MAY)).toEqual({ start: '2027-05-14', nights: 2 });
    expect(gapWhen(brief, 'No trains between Lisbon and Porto.', MAY)).toEqual(MAY);
    expect(gapWhen(brief, 'No fares were found.', MAY)).toEqual(MAY);
  });
});

describe('the same thing missing in several towns', () => {
  it('is one line and one of the count, with a link for each town that says so', () => {
    const b = board();
    const of = (key: string, name: string) => ({ key: `weather-${key}`, section: 'climate' as const, placeKey: key, text: `The weather records for ${name} could not be read just now.`, links: [{ label: 'Climate by month', provider: 'Sample search', template: `https://example.com/?q=${key}` }] });
    b.gaps = [of('lisbon', 'Lisbon'), { key: 'fares', section: 'flights', text: 'No fares were found.', links: [] }, of('porto', 'Porto')];
    const [weather, fares, ...rest] = gapsAtEnd(b);
    expect(rest).toEqual([]);
    expect(fares.text).toBe('No fares were found.');
    expect(weather.text).toBe('The weather records for Lisbon and Porto could not be read just now.');
    expect(gapLinks(b.brief, weather, MAY).map((l) => `${l.words} ${l.href}`)).toEqual(['Lisbon: climate by month https://example.com/?q=lisbon', 'Porto: climate by month https://example.com/?q=porto']);
    // One town alone keeps its own words.
    b.gaps = [of('porto', 'Porto')];
    expect(gapsAtEnd(b)).toEqual(b.gaps);
    expect(gapLinks(b.brief, gapsAtEnd(b)[0], MAY)[0].words).toBe('Climate by month');
  });
});

describe('dated links', () => {
  const { brief, stays, legs } = board();
  it('puts the dates in the address and in the words', () => {
    const l = datedLink(stays[0].links[0], { start: '2027-05-10', nights: 4 }, brief)!;
    expect(l.href).toContain('checkin=2027-05-10&checkout=2027-05-14');
    expect(l.words).toBe(`Prices for ${formatSpan('2027-05-10', '2027-05-14')}`);
  });
  it('dates a one way link by the day of that leg and a round trip by the whole trip', () => {
    const one = { links: [{ label: 'See fares', provider: 'X', template: 'https://example.com/{depart}' }] };
    expect(legLinks(one, legs[1], MAY, brief)[0].words).toBe(`See fares for ${formatDay('2027-05-14')}`);
    expect(legLinks(legs[0].options[0], legs[0], MAY, brief)[0].words).toBe(`See fares for ${formatSpan('2027-05-10', '2027-05-16')}`);
  });
  it('says the day home of a flight home, not the whole trip', () => {
    const home = { links: [{ label: 'Fares', provider: 'X', template: 'https://example.com/opo/ord/{return}' }] };
    expect(legLinks(home, legs[2], MAY, brief)[0]).toMatchObject({ href: 'https://example.com/opo/ord/2027-05-16', words: `Fares for ${formatDay('2027-05-16')}` });
  });
  it('leaves out an address that is not a web page', () => {
    expect(datedLink({ label: 'x', provider: 'x', template: 'javascript:alert(1)' }, MAY, brief)).toBeNull();
  });
  it('adds the way there once', () => {
    expect(withDirections([], { lat: 1, lng: 2 }).map((l) => l.words)).toEqual(['Directions']);
    expect(withDirections([{ href: 'https://a.b', words: 'Directions', provider: 'Google Maps' }], { lat: 1, lng: 2 })).toHaveLength(1);
    expect(withDirections([], {})).toEqual([]);
  });
});

describe('links that count their days from the day the trip leaves', () => {
  const { brief, legs } = board();
  // Four nights in Lisbon, then two in Porto: the way it is written for the second stop.
  const rooms = { label: 'Rooms free', provider: 'Booking.com', template: 'https://www.booking.com/?checkin={day4}&checkout={day6}' };
  const porto = stopWhen(brief, 'porto', MAY);

  it('does not add the days before a stop a second time', () => {
    const [l] = datedLinks([rooms], porto, brief, MAY);
    expect(l.href).toBe('https://www.booking.com/?checkin=2027-05-14&checkout=2027-05-16');
    expect(l.words).toBe(`Rooms free for ${formatSpan('2027-05-14', '2027-05-16')}`);
    expect(gapLinks(brief, { section: 'stays', text: 'No rooms were found in Porto.', links: [rooms] }, MAY)[0].href).toBe(l.href);
  });
  it('opens a train between two stops on the day they change towns', () => {
    const train = { links: [{ label: 'See times', provider: 'X', template: 'https://example.com/{day4}' }, { label: 'Short', provider: 'Y', template: 'https://example.com/{day4YYMMDD}' }] };
    expect(legLinks(train, legs[1], MAY, brief).map((l) => l.href)).toEqual(['https://example.com/2027-05-14', 'https://example.com/270514']);
  });
  it('moves with the stop when the trip gets longer or shorter', () => {
    for (const nights of [3, 6, 9, 12]) {
      const trip = { ...MAY, nights };
      const there = stopWhen(brief, 'porto', trip);
      expect(datedLinks([rooms], there, brief, trip)[0].href).toContain(`checkin=${there.start}&checkout=${addDays(there.start, there.nights)}`);
    }
  });
  it('keeps a stay that begins with the trip on its own nights', () => {
    const first = { ...rooms, template: 'https://www.booking.com/?checkin={depart}&checkout={day4}' };
    expect(datedLink(first, stopWhen(brief, 'lisbon', MAY), brief, MAY)!.words).toBe(`Rooms free for ${formatSpan('2027-05-10', '2027-05-14')}`);
  });
  it('gives the whole trip to a round trip fare, whichever town the gap names', () => {
    const fare = { label: 'Exact fares', provider: 'Z', template: 'https://example.com/{depart}/{return}' };
    expect(gapLinks(brief, { section: 'flights', text: 'No fare to Lisbon was found.', links: [fare] }, MAY)[0].href).toBe('https://example.com/2027-05-10/2027-05-16');
  });
});

describe('a town the trip comes back to', () => {
  const b = board((x) => {
    x.brief.stops = [{ ...x.brief.stops[0], nights: 3 }, { ...x.brief.stops[1], nights: 2 }, { ...x.brief.stops[0], key: 'lisbon-2', nights: 1 }];
  });
  it('has its nights apart, and the same places on each of them', () => {
    const groups = byStop(b.stays, b.brief, MAY);
    expect(groups.map((g) => [g.key, g.when, g.items.map((i) => i.key), !!g.again])).toEqual([
      ['lisbon', { start: '2027-05-10', nights: 3 }, ['stay-1'], false],
      ['lisbon-2', { start: '2027-05-15', nights: 1 }, ['stay-1'], true]
    ]);
    expect(groups.map((g) => datedLinks(b.stays[0].links, g.when, b.brief, MAY)[0].href.match(/checkin=\S+?&checkout=[\d-]+/)![0])).toEqual(['checkin=2027-05-10&checkout=2027-05-13', 'checkin=2027-05-15&checkout=2027-05-16']);
  });
  it('dates a gap about it once for every visit', () => {
    const gap = { section: 'stays' as const, text: 'No rooms were found in Lisbon.', links: [{ label: 'Rooms free', provider: 'B', template: 'https://example.com/{depart}/{return}' }] };
    expect(gapLinks(b.brief, gap, MAY).map((l) => l.href)).toEqual(['https://example.com/2027-05-10/2027-05-13', 'https://example.com/2027-05-15/2027-05-16']);
  });
  it('is not mistaken for another town of the same name', () => {
    const two = board((x) => {
      x.brief.stops[1] = { ...x.brief.stops[1], name: 'Lisbon' };
    });
    expect(byStop(two.stays, two.brief, MAY).map((g) => g.key)).toEqual(['lisbon']);
  });
});

describe('what the map says about a diet', () => {
  it('is said in words, whatever stands after it', () => {
    expect(matchWords('OpenStreetMap: diet:vegan=only. The map has no egg-free tag; vegan food has no eggs.')).toBe('OpenStreetMap lists it as vegan only. The map has no egg-free tag; vegan food has no eggs.');
    expect(matchWords('OpenStreetMap: diet:vegan=only, diet:gluten_free=yes')).toBe('OpenStreetMap lists it as vegan only and lists gluten free dishes');
    expect(matchWords('OpenStreetMap: diet:vegetarian=yes, diet:vegan=yes')).toBe('OpenStreetMap lists vegetarian and vegan dishes');
    expect(matchWords('OpenStreetMap: diet:vegetarian=limited. Few choices: ask first.')).toBe('OpenStreetMap lists a few vegetarian dishes. Few choices: ask first.');
    expect(matchWords('OpenStreetMap: cuisine=vegan. Vegan food has no eggs.')).toBe('OpenStreetMap lists the kitchen as vegan. Vegan food has no eggs.');
    expect(matchWords('Its page says so. OpenStreetMap: diet:halal=no')).toBe('Its page says so. OpenStreetMap says it has no halal dishes');
    expect(matchWords('The menu says so')).toBe('The menu says so');
  });
});

describe('book by', () => {
  it('reads a lead time only when the source gives a number', () => {
    expect(leadDays('Book at least 3 weeks in advance')).toBe(21);
    expect(leadDays('two to three days ahead')).toBe(3);
    expect(leadDays('Reserve one month before')).toBe(30);
    expect(leadDays('Queues are long by late morning')).toBeNull();
    expect(leadDays('Tickets are valid for 3 days')).toBeNull();
  });
  it('counts from the planned day, or from the first day at that stop', () => {
    const b = board();
    const point = { text: 'Book 10 days ahead', src: [] };
    expect(bookBy(point, b.sights[0], b, MAY, '2027-01-01')).toEqual({ by: '2027-05-01', visit: '2027-05-11', planned: true, past: false });
    b.days = [];
    expect(bookBy(point, b.sights[2], b, MAY, '2027-05-05')).toEqual({ by: '2027-05-04', visit: '2027-05-14', planned: false, past: true });
    expect(bookBy({ text: 'Busy', src: [] }, b.sights[0], b, MAY, '2027-01-01')).toBeNull();
  });
  it('reads today where the person is', () => {
    expect(todayHere(new Date(2027, 0, 5, 23, 30))).toBe('2027-01-05');
  });
  it('works out how long a passport has to be valid, by the rule in the note', () => {
    expect(passportUntil('Your passport must be valid for six months beyond your stay.', MAY)).toBe('2027-11-16');
    expect(passportUntil('Passport valid for 6 months from the date of entry', MAY)).toBe('2027-11-10');
    expect(passportUntil('Passport must be valid three months after departure', { start: '2027-11-20', nights: 10 })).toBe('2028-02-29');
    expect(passportUntil('Passport must be valid for 6 months', MAY)).toBeNull();
    expect(passportUntil('Stay up to three months after arrival', MAY)).toBeNull();
    // The rule the board carries comes before the words, and "arrival" is the day they land.
    const rule = (from: 'arrival' | 'departure', months: number) => passportUntil({ text: 'See the page', validity: { from, months } }, { ...MAY, lands: 1 });
    expect([rule('arrival', 3), rule('departure', 3), rule('arrival', 0)]).toEqual(['2027-08-11', '2027-08-16', '2027-05-16']);
  });
  it('counts it from the day they leave that country, on a trip through two', () => {
    const { brief } = board();
    brief.stops[1].country = 'Spain';
    const rule = (country: string, from: 'arrival' | 'departure') => {
      const note = { text: `${country}: valid for three months.`, validity: { from, months: 3 } };
      return passportUntil(note, daysInCountry(note, brief, MAY));
    };
    // Lisbon is Portugal, May 10 to 14; Porto stands for Spain, May 14 to 16.
    expect([rule('Portugal', 'departure'), rule('Spain', 'departure'), rule('Portugal', 'arrival'), rule('Spain', 'arrival')]).toEqual(['2027-08-14', '2027-08-16', '2027-08-10', '2027-08-14']);
    expect(daysInCountry({ text: 'The page names no country.' }, brief, MAY)).toEqual(MAY);
  });
  it('reads the lead time the board carries before the words of the page', () => {
    const b = board();
    const point = { text: 'Tickets go fast', src: [], lead: { n: 2, unit: 'week' as const } };
    expect(bookBy(point, b.sights[0], b, MAY, '2027-01-01')).toMatchObject({ by: '2027-04-27', visit: '2027-05-11' });
    expect(doBy({ lead: { n: 1, unit: 'month' } }, MAY)).toBe('2027-04-10');
    expect(doBy({}, MAY)).toBeNull();
  });
  it('follows a visit that moved with its town on a longer trip', () => {
    const b = board();
    const point = { text: 'Book 10 days ahead', src: [] };
    // Ribeira is on the first day in Porto: day 5 of the plan, day 7 of nine nights.
    expect(bookBy(point, b.sights[2], b, MAY, '2027-01-01')).toMatchObject({ visit: '2027-05-14' });
    expect(bookBy(point, b.sights[2], b, { start: '2027-05-10', nights: 9 }, '2027-01-01')).toMatchObject({ visit: '2027-05-16', planned: true });
  });
});

describe('order and money', () => {
  it('puts prices in one currency in order, and the unpriced last', () => {
    const b = board((x) => {
      const s = x.stays[0];
      x.stays = [{ ...s, key: 'none', price: undefined }, { ...s, key: 'eur', price: { ...s.price!, low: 100, currency: 'EUR' } }, { ...s, key: 'usd', price: { ...s.price!, low: 105, currency: 'USD' } }];
    });
    // 105 dollars are 91 euros at the board's rate.
    expect(sortItems(b.stays, 'price', b).map((s) => s.key)).toEqual(['usd', 'eur', 'none']);
  });
  it('puts the surest kitchen and the asked-for sight first', () => {
    const b = board((x) => x.food.reverse());
    expect(sortItems(b.food, 'fit', b).map((f) => f.match)).toEqual(['all', 'ask']);
    expect(sortItems(b.sights, 'fit', b)[0].name).toBe('Sintra');
  });
  it('writes a price in the money at home only when a rate says so', () => {
    const b = board();
    expect(inHomeMoney({ low: 87, high: 174, currency: 'EUR' }, b)).toEqual({ low: 100, high: 200, currency: 'USD' });
    expect(inHomeMoney({ low: 87, currency: 'USD' }, b)).toBeNull();
    expect(inHomeMoney({ low: 87, currency: 'JPY' }, b)).toBeNull();
  });
});

describe('scales', () => {
  it('ends on a round number past the largest value', () => {
    expect(timeScale([180, 210])).toEqual({ max: 240, ticks: [0, 120, 240] });
    expect(moneyScale([45])).toEqual({ max: 60, ticks: [0, 20, 40, 60] });
    expect(timeScale([])).toBeNull();
    expect(moneyScale([0])).toBeNull();
    for (const top of [0.4, 3, 17, 99, 100, 640, 12345]) {
      const s = moneyScale([top])!;
      expect(s.max).toBeGreaterThanOrEqual(top);
      expect(s.ticks.length).toBeLessThanOrEqual(5);
    }
  });
});

describe('one leg, every way', () => {
  const add = (b: TripBoardData, o: Partial<TripOption>): void => {
    between(b).options.push({ key: 'new', mode: 'taxi', name: 'New way', pros: [], cons: [], links: [], src: [], ...o });
  };
  const one = (v: ReturnType<typeof legView>, key: string) => v.rows.find((r) => r.option.key === key)!;

  it('names the fastest and the cheapest, and what the time costs', () => {
    const b = board();
    const v = legView(between(b), b, view(b));
    expect(v.best.map((x) => [x.what, x.name])).toEqual([['fastest', 'Alfa Pendular'], ['cheapest', 'Express coach']]);
    expect(v.tradeOff).toBe(`Alfa Pendular saves about 30 min over Express coach and costs about ${formatMoney(24, 'USD')} more per person.`);
    // In the money of the person who asks, as the total is.
    expect(v.money).toMatchObject({ currency: 'USD', per: 'per person' });
  });

  it('keeps an unknown price and time unknown', () => {
    const b = board((x) => add(x, {}));
    expect(one(legView(between(b), b, view(b)), 'new')).toMatchObject({ minutes: null, cost: null });
  });

  it('compares a taxi for the group with tickets for everyone', () => {
    const b = board((x) => add(x, { price: { low: 300, currency: 'EUR', per: 'group', basis: 'reported', src: [] } }));
    b.rates = [];
    const v = legView(between(b), b, view(b));
    expect(v.money?.per).toBe('for 2 people');
    expect(one(v, 'train').cost).toEqual({ low: 60, high: 90 });
    expect(one(v, 'train').party).toMatchObject({ low: 60, high: 90 });
    expect(one(v, 'train').price).toMatchObject({ low: 30, high: 45 });
    expect(one(v, 'new').cost).toEqual({ low: 300, high: 300 });
    expect(one(v, 'new').party).toBeUndefined();
  });

  it('says why a price is not on the scale instead of comparing two kinds', () => {
    const b = board((x) => {
      add(x, { key: 'hire', mode: 'car', name: 'Hire car', price: { low: 40, currency: 'EUR', per: 'day', basis: 'reported', src: [] } });
      add(x, { key: 'round', mode: 'bus', name: 'Return coach', price: { low: 20, currency: 'EUR', per: 'person', basis: 'reported', covers: 'round trip', src: [] } });
      add(x, { key: 'yen', mode: 'bus', name: 'Yen coach', price: { low: 900, currency: 'JPY', per: 'person', basis: 'reported', src: [] } });
    });
    const v = legView(between(b), b, view(b));
    expect(one(v, 'hire')).toMatchObject({ cost: null, offScale: 'priced by the day, so not on the scale' });
    // Its own line says that it is a round trip.
    expect(one(v, 'round').offScale).toBe('so not on the scale of the one-way prices');
    expect(one(v, 'yen').offScale).toBe('in JPY, with no rate to compare it');
  });

  it('says that a flight time leaves out the airports when it stands beside a train', () => {
    const b = board((x) => add(x, { mode: 'flight', name: 'Air', minutes: 55, price: { low: 80, currency: 'EUR', per: 'person', basis: 'reported', src: [] } }));
    const v = legView(between(b), b, view(b));
    expect(v.mixedAir).toBe(true);
    expect(v.tradeOff).toMatch(/before the time at the airports/);
  });

  it('shows the fare of the chosen month for the one flight out', () => {
    const b = board(byMonth);
    const may = legView(b.legs[0], b, view(b));
    expect(may.rows[0]).toMatchObject({ month: '2027-05', price: { low: 680 } });
    const july = legView(b.legs[0], b, view(b, { start: '2027-07-05', nights: 6 }));
    expect(july.rows[0].price?.low).toBe(960);
    // A fare a service returned for the exact dates is never replaced by a month's.
    b.legs[0].options[0].price!.basis = 'live';
    expect(legView(b.legs[0], b, view(b)).rows[0].month).toBeUndefined();
  });

  it('sorts by time and price with the unknown last, and leaves out what was put away', () => {
    const b = board();
    const keys = (sort: 'time' | 'price') => legView(between(b), b, view(b), sort).rows.map((r) => r.option.key);
    expect(keys('time')).toEqual(['train', 'car', 'bus']);
    expect(keys('price')).toEqual(['bus', 'train', 'car']);
    expect(legView(between(b), b, view(b), 'fit', new Set(['bus'])).rows.map((r) => r.option.key)).toEqual(['train', 'car']);
  });

  it('puts the ways a person prefers first and the ones they refuse last', () => {
    const b = board((x) => Object.assign(x.brief, { prefer: ['bus'], refuse: ['train'] }));
    expect(legView(between(b), b, view(b)).rows.map((r) => r.option.key)).toEqual(['bus', 'car', 'train']);
  });

  it('calls a fare of other dates old, and out of the running for the best', () => {
    const b = board();
    const rows = (when: { start: string; nights: number }) => legView(b.legs[0], b, view(b, when)).rows;
    expect(rows({ start: '2027-06-28', nights: 6 }).some((r) => r.stale)).toBe(false);
    expect(legView(b.legs[0], b, view(b, { start: '2027-06-28', nights: 6 })).best.map((x) => `${x.what} ${x.name}`)).toEqual(['fastest TAP Air Portugal', 'cheapest United Airlines', 'fewest TAP Air Portugal']);
    // One day later, or one night longer on a return ticket, is another fare.
    for (const when of [{ start: '2027-06-29', nights: 6 }, { start: '2027-06-28', nights: 7 }]) {
      expect(rows(when).every((r) => r.stale), JSON.stringify(when)).toBe(true);
      expect(legView(b.legs[0], b, view(b, when)).best).toEqual([]);
    }
  });

  it('calls the clocks of another day old, also on a way home without a price of its own', () => {
    const b = board();
    const home = (start: string) => legView(b.legs[2], b, view(b, { start, nights: 6 })).rows.map((r) => !!r.stale);
    expect(home('2027-06-28')).toEqual([false, false]);
    expect(home('2027-07-05')).toEqual([true, true]);
  });

  it('puts the legs in the order of the trip, whatever order they were found in', () => {
    const b = board();
    const ride = (from: string, to: string) => ({ ...b.legs[1], key: `${from}-${to}`, kind: 'local' as const, from, to });
    const mixed = [b.legs[2], ride('lisbon', 'lisbon'), b.legs[1], ride('LIS', 'lisbon'), b.legs[0], ride('home', 'ORD')];
    expect(legsInOrder(mixed, b.brief).map((l) => l.key)).toEqual(['home-ORD', 'leg-out', 'LIS-lisbon', 'lisbon-lisbon', 'leg-lis-opo', 'leg-home']);
  });

  it('puts what is missing beside its place, and leaves the rest for the end', () => {
    const b = board();
    const gap = (over: object) => gapHome({ key: 'g', section: 'stays', text: 'None found', links: [], ...over } as TripBoardData['gaps'][number], b);
    expect(gap({ placeKey: 'lisbon' })).toEqual({ list: 'stays', placeKey: 'lisbon' });
    // No room was found in Porto, so there is no group of Porto to stand under.
    expect(gap({ placeKey: 'porto' })).toBeNull();
    expect(gap({ placeKey: 'porto', section: 'food' })).toEqual({ list: 'food', placeKey: 'porto' });
    expect(gap({})).toBeNull();
  });

  it('starts on the first dates the board has', () => {
    const b = board();
    expect(() => legView(between(b), b, view(b, firstWhen(b.brief)))).not.toThrow();
  });
});
