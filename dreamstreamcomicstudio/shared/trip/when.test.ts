import { describe, expect, it } from 'vitest';
import { sampleTripBoard } from './sample';
import {
  addDays, bedWhen, budgetFor, clampWhen, climateFor, comfortOf, compareViews, convert, daylightHours, dayOfYear, daysBetween, endOf, eventsFor, fareFits, fillLink, firstWhen, isDay,
  dayOnTrip, landingOf, legWhen, monthsBetween, nightless, nightsUntil, plannedDays, priceForMonth, roomFits, startRange, stopWhen, suggestWhen, tooShortFor, tripKind, tripView, weekOf
} from './when';
import type { TripBoardData, TripMonthPrice } from './types';

const board = () => sampleTripBoard();
const when = (start: string, nights = 6) => ({ start, nights });

describe('days', () => {
  it('counts across month ends, leap days and clock changes', () => {
    expect(addDays('2027-02-27', 3)).toBe('2027-03-02');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(daysBetween('2027-03-10', '2027-03-20')).toBe(10);
    expect(dayOfYear('2027-01-01')).toBe(1);
    expect(weekOf('2027-01-08')).toBe(1);
    expect(weekOf('2028-12-31')).toBe(51);
    expect(isDay('2027-02-30')).toBe(false);
    expect(isDay('soon')).toBe(false);
    expect(monthsBetween('2026-11-20', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });

  it('keeps the whole trip inside the window', () => {
    const { brief } = board();
    expect(startRange(brief, 6)).toEqual({ from: '2027-03-01', to: '2027-10-25' });
    expect(clampWhen(brief, when('2027-12-24'))).toEqual(when('2027-10-25'));
    expect(clampWhen(brief, when('2020-01-01', 0))).toEqual({ start: '2027-03-01', nights: 1 });
    expect(clampWhen(brief, when('nonsense'))).toEqual(when('2027-03-01'));
    // A window shorter than the trip: the trip starts when the window does.
    expect(startRange({ windowFrom: '2027-03-01', windowTo: '2027-03-03' }, 6)).toEqual({ from: '2027-03-01', to: '2027-03-01' });
    expect(firstWhen({ ...brief, start: '2027-05-04' })).toEqual(when('2027-05-04'));
    expect(firstWhen(brief).start).toBe('2027-06-28');
  });
});

describe('fillLink', () => {
  it('writes the chosen dates into the link', () => {
    const link = { template: 'https://example.com/{departYYMMDD}/{returnYYMMDD}?in={depart}&out={return}&n={nights}&a={adults}&m={month}' };
    expect(fillLink(link, when('2027-05-04'), { adults: 2 })).toBe('https://example.com/270504/270510?in=2027-05-04&out=2027-05-10&n=6&a=2&m=2027-05');
  });
  it('gives nothing for an unknown field or a link that is not https', () => {
    expect(fillLink({ template: 'https://example.com/{hotel}' }, when('2027-05-04'), { adults: 1 })).toBeNull();
    expect(fillLink({ template: 'javascript:alert(1)' }, when('2027-05-04'), { adults: 1 })).toBeNull();
    expect(fillLink({ template: 'http://example.com' }, when('2027-05-04'), { adults: 1 })).toBeNull();
  });
});

describe('climateFor', () => {
  it('gives the range of past years over the whole stay', () => {
    const c = climateFor(board(), 'lisbon', when('2027-07-20'))!;
    expect(c.from).toBe('history');
    expect(c.years).toBe('2006 to 2025');
    expect(c.highC.low).toBeLessThan(c.highC.mid);
    expect(c.highC.high).toBeGreaterThan(c.highC.mid);
    expect(c.src).toEqual(['s-climate']);
  });
  it('uses a forecast only when every day has one, rain included', () => {
    const b = board();
    const day = (date: string, more = {}) => ({ placeKey: 'lisbon', date, highC: 20, lowC: 11, rainChance: 50, src: ['s-fx'], ...more });
    b.forecast = [day('2027-05-04'), day('2027-05-05')];
    expect(climateFor(b, 'lisbon', when('2027-05-04', 1))).toMatchObject({ from: 'forecast', highC: { mid: 20 }, wetDays: 1 });
    expect(climateFor(b, 'lisbon', when('2027-05-04', 2))!.from).toBe('history');
    b.forecast = [day('2027-05-04'), day('2027-05-05', { rainChance: undefined })];
    expect(climateFor(b, 'lisbon', when('2027-05-04', 1))!.from).toBe('history');
  });
  it('says nothing for a place or a week it has no records for', () => {
    const b = board();
    expect(climateFor(b, 'faro', when('2027-05-04'))).toBeNull();
    b.climate[0].weeks = b.climate[0].weeks.filter((w) => w.week !== weekOf('2027-05-06'));
    expect(climateFor(b, 'lisbon', when('2027-05-04'))).toBeNull();
  });
});

describe('daylightHours', () => {
  it('matches known days within a quarter of an hour', () => {
    expect(daylightHours(0, '2027-03-21')).toBeCloseTo(12.1, 1);
    expect(Math.abs(daylightHours(51.5, '2027-06-21') - 16.6)).toBeLessThan(0.25);
    expect(Math.abs(daylightHours(51.5, '2027-12-21') - 7.8)).toBeLessThan(0.25);
    expect(daylightHours(78, '2027-06-21')).toBe(24);
    expect(daylightHours(78, '2027-12-21')).toBe(0);
  });
});

describe('prices', () => {
  const p = (more: Partial<TripMonthPrice>): TripMonthPrice => ({ what: 'flight', month: '2027-05', low: 500, currency: 'USD', per: 'person', basis: 'reported', src: ['x'], ...more });
  it('takes the exact month before the month in general, and the best known figure first', () => {
    const list = [p({ month: '05', low: 300 }), p({ low: 500 }), p({ low: 540, basis: 'live' })];
    expect(priceForMonth(list, 'flight', '2027-05')!.low).toBe(540);
    expect(priceForMonth(list, 'flight', '2028-05')!.low).toBe(300);
  });
  it('never borrows a price from another month', () => {
    expect(priceForMonth([p({})], 'flight', '2027-06')).toBeNull();
    expect(priceForMonth([p({})], 'stay', '2027-05')).toBeNull();
  });
  it('converts at the published rate, both ways and through a shared currency', () => {
    const rates = [{ from: 'USD', to: 'EUR', rate: 0.8, src: [] }, { from: 'USD', to: 'PEN', rate: 3.4, src: [] }];
    expect(convert(100, 'USD', 'EUR', rates)).toBe(80);
    expect(convert(80, 'EUR', 'USD', rates)).toBeCloseTo(100);
    expect(convert(80, 'EUR', 'PEN', rates)).toBeCloseTo(340);
    expect(convert(80, 'EUR', 'JPY', rates)).toBeNull();
  });
});

describe('budgetFor', () => {
  it('counts meals from the day they land', () => {
    const b = board();
    b.budget!.lines.push({ key: 'food', label: 'Food', basis: 'estimate', scales: 'nights', src: [], how: `4 people, two meals a day for ${b.brief.nights} days, at the prices of 7 places on this board`, low: 600, high: 1200 });
    const food = (lands: number) => budgetFor(b, { start: '2027-06-28', nights: b.brief.nights, lands })!.lines.find((l) => l.key === 'food')!;
    expect(food(1)).toMatchObject({ low: 600, high: 1200, how: expect.stringContaining(`for ${b.brief.nights} days`) });
    // Two days on the way leave one day less on the ground than there are nights.
    expect(food(2)).toMatchObject({ low: 600 * (b.brief.nights - 1) / b.brief.nights, how: expect.stringContaining(`for ${b.brief.nights - 1} days`) });
  });

  it('moves the lines that depend on the month and on the nights', () => {
    const v = budgetFor(board(), when('2027-04-10', 3))!;
    const line = (key: string) => v.lines.find((l) => l.key === key)!;
    expect(line('b-fly')).toMatchObject({ low: 1220, high: 1500 });
    expect(line('b-stay')).toMatchObject({ low: 380, high: 550 });
    expect(line('b-train')).toMatchObject({ low: 69, high: 103 });
    expect(v.low).toBe(1669);
    expect(v.limit).toMatchObject({ amount: 3600, verdict: 'under' });
  });
  it('says when a line could not be moved to the month', () => {
    const b = board();
    b.monthPrices = b.monthPrices.filter((p) => p.month !== '2027-04');
    expect(budgetFor(b, when('2027-04-10'))!.lines[0]).toMatchObject({ low: 1360, notForMonth: true });
  });
  it('is close when only the low end fits, over when nothing does', () => {
    const b = board();
    b.brief.budget = { amount: 2300, currency: 'USD', per: 'group' };
    expect(budgetFor(b, when('2027-05-10'))!.limit!.verdict).toBe('close');
    b.brief.budget = { amount: 500, currency: 'USD', per: 'person' };
    expect(budgetFor(b, when('2027-05-10'))!.limit).toMatchObject({ amount: 1000, verdict: 'over' });
  });
});

describe('eventsFor', () => {
  it('finds yearly and dated events the stay touches, across a new year too', () => {
    const { events } = board();
    expect(eventsFor(events, when('2027-04-22')).map((e) => e.name)).toEqual(['Freedom Day']);
    expect(eventsFor(events, when('2027-04-22'))[0].on).toEqual({ from: '2027-04-25', to: '2027-04-25' });
    expect(eventsFor(events, when('2027-08-01'))).toEqual([]);
    const season = [{ key: 'x', name: 'Winter closure', from: '12-20', to: '01-10', yearly: true, kind: 'closure' as const, src: [] }];
    expect(eventsFor(season, when('2027-01-05'))[0].on).toEqual({ from: '2026-12-20', to: '2027-01-10' });
    expect(eventsFor(season, when('2027-12-28', 10))[0].on).toEqual({ from: '2027-12-20', to: '2028-01-10' });
  });
});

describe('a fare asked for one day', () => {
  const live = (more: Partial<TripMonthPrice> = {}): TripBoardData => {
    const b = board();
    b.monthPrices = [{ what: 'flight', month: '2027-06', low: 890, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip, economy; for these exact dates only', when: '2027-06-28', src: ['s-live'], ...more }];
    b.budget!.lines[0].how = '2 people, round trip, economy; for these exact dates only';
    return b;
  };
  const flights = (b: TripBoardData, at: ReturnType<typeof when>) => budgetFor(b, at)!.lines.find((l) => l.key === 'b-fly')!;

  it('is a price of theirs on that day and that length only', () => {
    expect(tripView(live(), when('2027-06-28')).flight).toMatchObject({ low: 890 });
    expect(tripView(live(), when('2027-06-28')).flight!.stale).toBeUndefined();
    expect(tripView(live(), when('2027-06-20')).flight).toMatchObject({ low: 890, stale: true });
    // A return ticket is for its two days: another length is another fare.
    expect(tripView(live(), when('2027-06-28', 8)).flight).toMatchObject({ stale: true });
    expect(tripView(live({ covers: 'one way' }), when('2027-06-28', 8)).flight!.stale).toBeUndefined();
    // A typical fare of a month names no day and stands for the month.
    expect(tripView(board(), when('2027-06-03')).flight!.stale).toBeUndefined();
  });
  it('is said so in the budget, in the words of the price that is used', () => {
    expect(flights(live(), when('2027-06-28'))).toMatchObject({ how: '2 people, round trip, economy; for these exact dates only' });
    expect(flights(live(), when('2027-06-28')).seenFor).toBeUndefined();
    const other = flights(live(), when('2027-06-10'));
    expect(other).toMatchObject({ seenFor: '2027-06-28', how: '2 people, round trip, economy' });
    // Another month without a price keeps the figure and says so; it is not a fare for exact dates.
    expect(flights(live(), when('2027-08-10'))).toMatchObject({ notForMonth: true, how: '2 people, round trip, economy' });
  });
  it('never keeps the words of the month the board opened with', () => {
    const b = board();
    b.budget!.lines[0].how = '2 people, round trip, economy, at May 2027 prices';
    expect(flights(b, when('2027-07-10')).how).toBe('2 people, round trip, economy');
  });
  it('is not compared like for like with a fare for the chosen days', () => {
    const b = live();
    b.monthPrices.push({ ...b.monthPrices[0], month: '2027-07', low: 990, when: '2027-07-12' });
    // The way there without a fare of its own: with one, that is the fare of the 28th.
    b.legs[0].options.forEach((o) => { if (o.mode === 'flight') delete o.price; });
    const diff = (x: string, y: string) => compareViews(b, tripView(b, when(x)), tripView(b, when(y))).find((d) => d.what === 'flight')!;
    expect(diff('2027-06-28', '2027-07-12').like).toBe(true);
    expect(diff('2027-06-28', '2027-07-20').like).toBe(false);
  });
});

describe('the rooms of several towns, added up again', () => {
  /** Four nights at 100 and two at 50, as the server adds them up. */
  const rooms = (): TripBoardData => {
    const b = board();
    b.stays = [{ ...b.stays[0], price: { ...b.stays[0].price!, low: 100, high: 100, currency: 'USD' } }, { ...b.stays[0], key: 'stay-2', placeKey: 'porto', price: { ...b.stays[0].price!, low: 50, high: 50, currency: 'USD' } }];
    Object.assign(b.budget!.lines[1], { key: 'stays', low: 500, high: 500, how: '6 nights, one room, from the cheapest to the dearest of 2 places on this board' });
    return b;
  };
  const line = (at: { start: string; nights: number; lands?: number }, picks?: Set<string>) => budgetFor(rooms(), at, picks)!.lines.find((l) => l.key === 'stays')!;

  it('counts each town at its own price for its own nights, and the words say the same nights', () => {
    expect(line({ start: '2027-06-28', nights: 6 })).toMatchObject({ low: 500, how: expect.stringMatching(/^6 nights, one room/) });
    // The night on the way is a night in the dearer town.
    expect(line({ start: '2027-06-28', nights: 6, lands: 1 })).toMatchObject({ low: 400, how: expect.stringMatching(/^5 nights, one room/) });
    // Six nights in Lisbon and three in Porto.
    expect(line({ start: '2027-06-28', nights: 9 })).toMatchObject({ low: 750, how: expect.stringMatching(/^9 nights/) });
    expect(line({ start: '2027-06-28', nights: 1 })).toMatchObject({ low: 100, how: expect.stringMatching(/^1 night,/) });
  });
  it('keeps the other towns at their own price when one is picked', () => {
    expect(line({ start: '2027-06-28', nights: 6, lands: 1 }, new Set(['stay-1']))).toMatchObject({ low: 400, pick: { part: true } });
    expect(line({ start: '2027-06-28', nights: 1 }, new Set(['stay-2']))).toMatchObject({ low: 100, pick: { kept: 'no night' } });
  });
  it('counts no way to a town the trip is too short for, and says so', () => {
    const b = rooms();
    b.budget!.lines[2] = { ...b.budget!.lines[2], key: 'way-1', label: 'Lisbon to Porto' };
    const v = budgetFor(b, { start: '2027-06-28', nights: 1 })!;
    expect(v.lines.map((l) => l.key)).toEqual(['b-fly', 'stays']);
    expect(v.missing[0]).toBe('The way past Porto');
  });
});

describe('compareViews', () => {
  it('lists what changes between two dates, in one currency', () => {
    const b = board();
    const diff = compareViews(b, tripView(b, when('2027-05-10')), tripView(b, when('2027-07-10')));
    expect(diff.find((d) => d.what === 'flight')).toMatchObject({ a: 680, b: 960, change: 280, currency: 'USD', like: true });
    expect(diff.find((d) => d.what === 'total')).toMatchObject({ change: 560 });
    expect(diff.find((d) => d.what === 'high')!.change).toBeGreaterThan(0);
  });
  it('leaves out a figure one of the dates does not have', () => {
    const b = board();
    b.monthPrices = b.monthPrices.filter((p) => p.month !== '2027-07');
    const diff = compareViews(b, tripView(b, when('2027-05-10')), tripView(b, when('2027-07-10')));
    expect(diff.some((d) => d.what === 'flight' || d.what === 'total')).toBe(false);
  });
  it('a total that holds a fare for other dates on both sides is no real comparison', () => {
    const b = board();
    b.monthPrices = [];
    Object.assign(b.budget!.lines[0], { key: 'flights', scales: 'fixed' });
    const [may, july] = [tripView(b, when('2027-05-10')), tripView(b, when('2027-07-10', 8))];
    expect(may.budget!.lines[0].seenFor).toBe('2027-06-28');
    expect(july.budget!.lines[0].seenFor).toBe('2027-06-28');
    expect(compareViews(b, may, july).find((d) => d.what === 'total')).toMatchObject({ like: false });
  });
  it('marks figures that are known in different ways', () => {
    const b = board();
    b.monthPrices.find((p) => p.month === '2027-07')!.basis = 'published';
    const diff = compareViews(b, tripView(b, when('2027-05-10')), tripView(b, when('2027-07-10')));
    expect(diff.find((d) => d.what === 'flight')!.like).toBe(false);
  });
});

describe('suggestWhen', () => {
  it('offers the cheapest month, the best weather and a quiet month', () => {
    const s = suggestWhen(board());
    expect(s.find((x) => x.kind === 'cheapest')).toMatchObject({ month: '2027-03', price: { low: 520 } });
    expect(s.find((x) => x.kind === 'quiet')!.month).toBe('2027-03');
    const best = s.find((x) => x.kind === 'weather')!;
    expect(best.climate!.wetShare).toBeLessThan(0.15);
  });
  it('sends nobody to a cheaper month that costs more than the fare found for their own days', () => {
    const b = board();
    const way = b.legs.find((l) => l.kind === 'main' && l.from === b.brief.origin!.key)!;
    const flight = way.options.find((o) => o.mode === 'flight')!;
    const read = (low: number) => Object.assign(flight, { price: { low, currency: 'USD', per: 'person', basis: 'live', covers: 'round trip', when: '2027-05-10', src: flight.src } });
    const now = when('2027-05-10', b.brief.nights);
    read(480);
    expect(suggestWhen(b, now.nights, now).find((x) => x.kind === 'cheapest')).toMatchObject({ month: '2027-03', price: { low: 520 }, own: { low: 480, basis: 'live' }, already: true });
    // Dearer than that month, or read for other days: the month is worth a look.
    read(600);
    expect(suggestWhen(b, now.nights, now).find((x) => x.kind === 'cheapest')!.already).toBeUndefined();
    read(480);
    const later = when('2027-07-10', b.brief.nights);
    expect(suggestWhen(b, later.nights, later).find((x) => x.kind === 'cheapest')!.already).toBeUndefined();
  });
  it('calls no price theirs that nobody read for their own days', () => {
    const b = board();
    const way = b.legs.find((l) => l.kind === 'main' && l.from === b.brief.origin!.key)!;
    way.options = way.options.filter((o) => o.mode !== 'flight');
    const cheapest = (start: string) => suggestWhen(b, b.brief.nights, when(start, b.brief.nights)).find((x) => x.kind === 'cheapest')!;
    const low = cheapest('2027-05-10').price!.low;
    const { covers: _said, ...month } = b.monthPrices.find((p) => p.what === 'flight')!;
    // A lower price for the month they are in, of a page that does not say what it is for.
    b.monthPrices = [...b.monthPrices.filter((p) => p.month !== '2027-05'), { ...month, month: '2027-05', low: low - 30 }];
    expect(cheapest('2027-05-10').already).toBeUndefined();
    // And one that was seen for the cheapest day of it.
    const flight = b.monthPrices.filter((p) => p.what === 'flight' && p.month !== '2027-05');
    b.monthPrices = [...flight, { ...flight[0], month: '2027-06', low: low - 10, when: '2027-06-03', per: 'person', covers: 'round trip' }];
    const june = cheapest('2027-06-20');
    expect([june.already, june.own]).toEqual([undefined, undefined]);
  });
  it('calls no month cheapest when only one has a price, or they are priced in different ways', () => {
    const b = board();
    b.monthPrices = b.monthPrices.slice(0, 1);
    expect(suggestWhen(b).some((x) => x.kind === 'cheapest')).toBe(false);
    const c = board();
    c.monthPrices = [{ ...c.monthPrices[0], basis: 'published' }, c.monthPrices[1]];
    expect(suggestWhen(c).some((x) => x.kind === 'cheapest')).toBe(false);
  });
  it('scores dry and mild above wet, cold or hot', () => {
    const s = (mid: number, wetShare: number) => comfortOf({ highC: { low: mid, mid, high: mid }, wetShare });
    expect(s(22, 0)).toBe(1);
    expect(s(22, 0.5)).toBeLessThan(s(22, 0.1));
    expect(s(38, 0)).toBeLessThan(s(26, 0));
    expect(s(2, 0)).toBeLessThan(s(17, 0));
  });
});

describe('the day they land', () => {
  const on = '2027-06-28';
  /** The way out without its clocks, so the hours and the two time zones have to say it. */
  const bare = (minutes?: number, change?: (b: TripBoardData) => void) => {
    const b = board();
    b.days = [];
    const { departs: _d, arrives: _a, ...one } = b.legs[0].options[0];
    b.legs[0].options = [{ ...one, minutes }];
    change?.(b);
    return landingOf(b, on);
  };

  it('is what the tickets say, and begins the first stop that much later', () => {
    const b = board();
    expect(landingOf(b, on)).toEqual({ days: 1 });
    const { when: own } = tripView(b, when(on));
    expect(stopWhen(b.brief, 'lisbon', own)).toEqual({ start: '2027-06-29', nights: 3 });
    // The next stop is where it was planned.
    expect(stopWhen(b.brief, 'porto', own)).toEqual({ start: '2027-07-02', nights: 2 });
  });
  it('counts the room from the day before when they land before dawn, and the days in town from the day they land', () => {
    const b = board();
    b.budget!.lines = [{ key: 'stays', label: 'Places to stay', how: '', low: 0, high: 0, basis: 'live', scales: 'nights', src: ['s-live'] }];
    b.stays = [{ ...b.stays[0], placeKey: 'lisbon', price: { low: 100, currency: 'USD', per: 'night', basis: 'live', src: ['s-live'] } }, { ...b.stays[0], key: 'p', placeKey: 'porto', price: { low: 10, currency: 'USD', per: 'night', basis: 'live', src: ['s-live'] } }];
    const lands = (clock: string) => { for (const o of b.legs[0].options) if (o.arrives) o.arrives = `2027-06-29T${clock}`; return tripView(b, when(on)); };
    const dawn = lands('01:20');
    expect(landingOf(b, on)).toEqual({ days: 1, early: '01:20' });
    expect(stopWhen(b.brief, 'lisbon', dawn.when)).toEqual({ start: '2027-06-29', nights: 3 });
    expect(stopWhen(b.brief, 'lisbon', bedWhen(dawn.when))).toEqual({ start: '2027-06-28', nights: 4 });
    expect(dawn.budget!.lines[0]).toMatchObject({ low: 420, how: expect.stringContaining('6 nights') });
    expect(lands('08:15').budget!.lines[0]).toMatchObject({ low: 320, how: expect.stringContaining('5 nights') });
  });
  it('takes the hour of a ticket for the day of that ticket only', () => {
    const b = board();
    for (const o of b.legs[0].options) if (o.arrives) o.arrives = '2027-06-29T01:20';
    expect(landingOf(b, on)).toEqual({ days: 1, early: '01:20' });
    // Another day is another flight: how many days it takes stays, the hour does not.
    expect(landingOf(b, '2027-07-05')).toEqual({ days: 1 });
    expect(tripView(b, when('2027-07-05')).when.early).toBeUndefined();
  });
  it('shares the nights by the day they land, and only the first bed is a night earlier', () => {
    const { brief } = board();
    brief.stops[0].nights = 1;
    brief.stops[1].nights = 5;
    for (const nights of [6, 7, 9]) {
      const at = { start: on, nights, lands: 1, early: true as const };
      const [town, bed] = [stopWhen(brief, 'lisbon', at), stopWhen(brief, 'lisbon', bedWhen(at))];
      expect(bed).toEqual({ start: '2027-06-28', nights: town.nights + 1 });
      // Porto keeps its days, and its room its nights.
      expect(stopWhen(brief, 'porto', bedWhen(at))).toEqual(stopWhen(brief, 'porto', at));
      expect(bed.nights + stopWhen(brief, 'porto', at).nights).toBe(nights);
    }
  });
  it('is worked out from the hours and the clocks when no ticket gives a time', () => {
    // Chicago to Lisbon, 11 h 30 min and six hours ahead: it lands on the next day whatever the hour.
    expect(bare(690)).toEqual({ days: 1 });
    // Eight hours and six ahead: an early start may land the same day, so half a day decides, and 14 is past it.
    expect(bare(300)).toEqual({ days: null });
    expect(bare(90, (b) => { b.brief.origin = { ...b.brief.stops[1], key: 'home' }; })).toEqual({ days: 0 });
  });
  it('is that of the way the plan takes when the ways differ, and of theirs once one is picked', () => {
    const b = board();
    b.days = [];
    b.legs[0].options[1].arrives = '2027-06-28T23:30';
    // The nonstop is the quicker one: the day plan, the budget and the first night go by it.
    expect(landingOf(b, on)).toEqual({ days: 0 });
    expect(landingOf(b, on, new Set(['fly-direct']))).toEqual({ days: 0 });
    expect(landingOf(b, on, new Set(['fly-stop']))).toEqual({ days: 1 });
    // Put away, the plan goes by the other one.
    expect(landingOf(b, on, undefined, new Set(['fly-direct']))).toEqual({ days: 1 });
    // Two picks that differ settle nothing.
    expect(landingOf(b, on, new Set(['fly-stop', 'fly-direct']))).toEqual({ days: null });
    b.legs[0].options = [];
    expect(landingOf(b, on)).toBeNull();
  });
  it('leaves a stop of one night without one when that night is in the air, and says how long a trip gives it back', () => {
    const { brief } = board();
    brief.stops[0].nights = 1;
    const at = { start: on, nights: 3, lands: 1 };
    // Nobody sleeps in Lisbon on the 28th: they land on the 29th and go on to Porto that day.
    expect(stopWhen(brief, 'lisbon', at)).toEqual({ start: '2027-06-29', nights: 0 });
    expect(nightless(brief, 'lisbon', at)).toBe('lands');
    expect(stopWhen(brief, 'porto', at)).toEqual({ start: '2027-06-29', nights: 2 });
    expect(nightsUntil(brief, ['lisbon'], at)).toBe(4);
    expect(stopWhen(brief, 'lisbon', { ...at, nights: 4 })).toEqual({ start: '2027-06-29', nights: 1 });
    expect(stopWhen(brief, 'porto', { ...at, nights: 4 })).toEqual({ start: '2027-06-30', nights: 2 });
    // The room was asked for the night in the air, so its price is for none of theirs.
    expect(roomFits({ when: on }, brief, 'lisbon', at)).toBe(false);
    expect(nightless(brief, 'lisbon', { start: on, nights: 3 })).toBeNull();
  });
});

describe('the nights of every stop, on every length of trip', () => {
  const PLANS = [[4, 2], [1, 1], [3, 1, 3], [7, 1, 6], [1, 5, 1], [2, 1, 1, 4], [1, 1, 1, 1, 1], [3, 0, 2], [10, 1, 1, 1], [2, 2, 2, 2, 2, 2, 2, 2]];
  const planOf = (nights: number[]) => {
    const { brief } = board();
    return { ...brief, nights: nights.reduce((a, b) => a + b, 0), stops: nights.map((n, i) => ({ ...brief.stops[0], key: `s${i}`, name: `Town ${i}`, nights: n })) };
  };
  const all = (run: (brief: ReturnType<typeof planOf>, at: { start: string; nights: number; lands?: number }, words: string) => void) => {
    for (const plan of PLANS) for (let nights = 1; nights <= 30; nights += 1) for (const lands of [0, 1, 2]) run(planOf(plan), { start: '2027-05-10', nights, ...(lands ? { lands } : {}) }, `${plan.join('+')} on ${nights} nights, landing after ${lands}`);
  };

  it('follow each other, never overlap, and add up to the trip', () => {
    all((brief, at, words) => {
      const stops = brief.stops.map((s) => stopWhen(brief, s.key, at));
      const lands = Math.min(at.lands ?? 0, at.nights);
      // A first stop without a night after landing ends where the next one begins.
      let day = addDays(at.start, 0);
      stops.forEach((w, i) => {
        expect(w.nights, words).toBeGreaterThanOrEqual(0);
        expect(w.start >= day, `${words}: stop ${i} begins before the one before it ends`).toBe(true);
        day = endOf(w);
      });
      const slept = stops.filter((w) => w.nights);
      slept.slice(1).forEach((w, i) => expect(w.start, words).toBe(endOf(slept[i])));
      expect(stops.reduce((sum, w) => sum + w.nights, 0), words).toBe(at.nights - lands);
      if (slept.length) expect([slept[0].start, endOf(slept[slept.length - 1])], words).toEqual([addDays(at.start, lands), endOf(at)]);
    });
  });
  it('keep the plan on its own length, and at least one night each on any other with room for it', () => {
    all((brief, at, words) => {
      const { lands: _lands, ...trip } = at;
      const nights = brief.stops.map((s) => stopWhen(brief, s.key, trip).nights);
      if (at.nights === brief.nights) expect(nights, words).toEqual(brief.stops.map((s) => s.nights));
      const towns = brief.stops.filter((s) => s.nights);
      if (at.nights >= towns.length) expect(towns.every((s) => stopWhen(brief, s.key, trip).nights >= 1), words).toBe(true);
      // Nobody has more than the whole trip, and only a trip of one town has all of it.
      if (at.nights > 1 && towns.length > 1) expect(Math.max(...nights), words).toBeLessThan(at.nights);
      // A longer trip never takes a night from a town.
      const longer = brief.stops.map((s) => stopWhen(brief, s.key, { ...trip, nights: at.nights + 1 }).nights);
      longer.forEach((n, i) => expect(n, words).toBeGreaterThanOrEqual(nights[i]));
    });
  });
  it('is the same for a town, for the day plan, for a journey and for a day in a link', () => {
    all((brief, at, words) => {
      let past = 0;
      const days = brief.stops.flatMap((s) => Array.from({ length: s.nights! }, (_, i) => ({ key: `${s.key}-${i}`, n: (past += 1), placeKey: s.key, title: s.name, items: [] })));
      const from = brief.stops.map((_, i) => brief.stops.slice(0, i).reduce((sum, s) => sum + s.nights!, 0));
      const plan = plannedDays({ brief, days }, at);
      brief.stops.forEach((s, i) => {
        if (!s.nights) return;
        const begins = legWhen(brief, { kind: 'between', from: `s${i - 1}`, to: s.key }, at);
        if (i) expect(addDays(at.start, dayOnTrip(brief, from[i], at)), words).toBe(begins.start);
        const first = plan.days.find((d) => d.key === `${s.key}-0`);
        // Nobody goes on before they are there: whoever lands later than that day of the plan leaves on the day they land.
        if (i && first) expect(addDays(at.start, Math.max(first.n - 1, Math.min(at.lands ?? 0, at.nights))), words).toBe(begins.start);
        // Nor has a town a day of its own on another length of trip that they reach on the day they go on, or home.
        const next = brief.stops[i + 1];
        const goesOn = next ? legWhen(brief, { kind: 'between', from: s.key, to: next.key }, at).start : endOf(at);
        expect(!!first, words).toBe(nightless(brief, s.key, { ...at, lands: 0 }) !== 'short' && (at.nights === brief.nights || begins.start < goesOn));
      });
      expect(new Set(plan.days.map((d) => d.n)).size, words).toBe(plan.days.length);
    });
  });
  it('are given to the longest stays when there are fewer nights than towns, and the others are named', () => {
    const brief = planOf([3, 1, 3]);
    expect(tooShortFor(brief, when('2027-05-10', 2)).map((s) => s.key)).toEqual(['s1']);
    expect(stopWhen(brief, 's1', when('2027-05-10', 2))).toEqual({ start: '2027-05-11', nights: 0 });
    expect(nightsUntil(brief, ['s1'], when('2027-05-10', 2))).toBe(3);
    // Planned with too few nights from the start: the last town waits for one and gets it on a longer trip.
    const short = planOf([1, 1, 0]);
    expect(tooShortFor(short, when('2027-05-10', 2)).map((s) => s.key)).toEqual(['s2']);
    expect(stopWhen(short, 's2', when('2027-05-10', 3))).toEqual({ start: '2027-05-12', nights: 1 });
    // A town that is only passed through by the plan is not missing a night.
    const past = planOf([3, 0, 2]);
    expect(nightless(past, 's1', when('2027-05-10', 5))).toBe('passing');
    expect(tooShortFor(past, when('2027-05-10', 9))).toEqual([]);
  });
  it('gives a town without days no weather', () => {
    const b = board();
    expect(tripView(b, when('2027-06-28', 1)).climate.map((c) => c.placeKey)).toEqual(['lisbon']);
    expect(suggestWhen(b, 1, tripView(b, when('2027-03-10', 1)).when).some((x) => x.kind === 'weather')).toBe(true);
  });
});

describe('the day plan on another length of trip', () => {
  const said = (nights: number) => {
    const p = plannedDays(board(), when('2027-06-28', nights));
    return [p.days.map((d) => `${d.n} ${d.key}`).join(', '), p.over.map((d) => d.key).join(', ')];
  };
  it('stays as it is on the planned length', () => {
    expect(said(6)).toEqual(['1 d1, 2 d2, 3 d3, 4 d4, 5 d5, 6 d6, 7 d7', '']);
  });
  it('moves the days of a town with the town, and the way home to the last day', () => {
    // Lisbon has six of nine nights now, so Porto starts on day 7.
    expect(said(9)).toEqual(['1 d1, 2 d2, 3 d3, 4 d4, 7 d5, 8 d6, 10 d7', '']);
    const { brief } = board();
    expect(stopWhen(brief, 'porto', when('2027-06-28', 9)).start).toBe(addDays('2027-06-28', 6));
  });
  it('gives back what a shorter trip has no room for', () => {
    expect(said(3)).toEqual(['1 d1, 2 d2, 3 d5, 4 d7', 'd3, d4, d6']);
  });
  it('puts the train on the day of the plan that says so, on every length', () => {
    for (let nights = 2; nights < 20; nights += 1) {
      const b = board();
      const at = when('2027-06-28', nights);
      const day = plannedDays(b, at).days.find((d) => d.key === 'd5')!;
      expect(addDays(at.start, day.n - 1), `${nights} nights`).toBe(legWhen(b.brief, b.legs[1], { ...at, lands: 1 }).start);
      expect(plannedDays(b, at).days.find((d) => d.key === 'd7')!.n, `${nights} nights`).toBe(nights + 1);
    }
  });
});

describe('a price asked for one date', () => {
  it('is a fare for that day and, on a return ticket, for that length', () => {
    const price = { when: '2027-06-28', covers: 'round trip, economy' };
    expect(fareFits(price, '2027-06-28', 6, 6)).toBe(true);
    expect(fareFits(price, '2027-06-29', 6, 6)).toBe(false);
    expect(fareFits(price, '2027-06-28', 8, 6)).toBe(false);
    expect(fareFits({ ...price, covers: 'one way' }, '2027-06-28', 8, 6)).toBe(true);
    expect(fareFits({ covers: 'one way' }, '2027-06-28', 6, 6)).toBeNull();
    expect(fareFits({ when: '2027-06' }, '2027-06-30', 6, 6)).toBe(true);
    expect([tripKind('Round-trip, economy'), tripKind('One way'), tripKind('second class'), tripKind(undefined)]).toEqual(['round', 'one', null, null]);
  });
  it('is a room for the nights at that stop, the day they leave counted in', () => {
    const { brief } = board();
    const at = { start: '2027-06-28', nights: 6, lands: 1 };
    expect(roomFits({ when: '2027-06-28' }, brief, 'lisbon', at)).toBe(true);
    expect(roomFits({ when: '2027-07-02' }, brief, 'lisbon', at)).toBe(false);
    expect(roomFits({ when: '2027-07-02' }, brief, 'porto', at)).toBe(true);
    expect(roomFits({}, brief, 'porto', at)).toBeNull();
  });
});

describe('what they picked, in the budget', () => {
  const at = { start: '2027-06-28', nights: 6, lands: 1 };
  const line = (v: ReturnType<typeof budgetFor>, key: string) => v!.lines.find((l) => l.key === key)!;
  it('counts the ticket of both flights they picked, when one way out is sold with two ways home', () => {
    const b = board();
    const [out, home] = [b.legs.find((l) => l.from === b.brief.origin!.key)!, b.legs.find((l) => l.to === b.brief.origin!.key)!];
    const ticket = (key: string, low: number, src: string) => ({ ...out.options[0], key, name: 'United Airlines', flights: ['UA881'], src: [src], price: { low, currency: 'USD', per: 'person' as const, basis: 'live' as const, covers: 'round trip', when: at.start, src: [src] } });
    out.options = [ticket('out', 1100, 'cheap'), ticket('out-late', 1650, 'dear')];
    home.options = ['cheap', 'dear'].map((src) => ({ key: `home-${src}`, mode: 'flight' as const, name: src, withOut: true as const, pros: [], cons: [], links: [], src: [src] }));
    const people = b.brief.adults;
    expect(line(budgetFor(b, at, new Set(['out', 'home-cheap'])), 'b-fly').low).toBe(1100 * people);
    expect(line(budgetFor(b, at, new Set(['out', 'home-dear'])), 'b-fly').low).toBe(1650 * people);
    expect(line(budgetFor(b, at, new Set(['out'])), 'b-fly').low).toBe(1100 * people);
  });
  it('takes the place of the range, and says what it does to the total', () => {
    const b = board();
    const open = budgetFor(b, at)!;
    const v = budgetFor(b, at, new Set(['fly-direct', 'bus']))!;
    // Two people at $1,012, and two at 9 to 22 euro.
    expect(line(v, 'b-fly')).toMatchObject({ low: 2024, high: 2024, basis: 'live', pick: { names: ['TAP Air Portugal'] } });
    expect(line(v, 'b-train').low).toBeCloseTo(18 / 0.87, 5);
    expect(v.picked).toBeCloseTo(v.low - open.low, 5);
    expect(open.picked).toBeUndefined();
  });
  it('is not counted when its price was seen for other dates, and the line says so', () => {
    const b = board();
    const later = { start: '2027-07-05', nights: 6, lands: 1 };
    const open = budgetFor(b, later)!;
    const v = budgetFor(b, later, new Set(['fly-direct']))!;
    expect(line(v, 'b-fly')).toMatchObject({ low: line(open, 'b-fly').low, high: line(open, 'b-fly').high, pick: { kept: 'dates', seenFor: '2027-06-28' } });
    expect(v.picked).toBeUndefined();
  });
  it('covers its own nights, and the rest stays a range', () => {
    const b = board();
    const v = budgetFor(b, at, new Set(['stay-1']))!;
    const open = line(budgetFor(b, at), 'b-stay');
    // Three of the five nights that need a room are in Lisbon, at 110 to 160 euro.
    expect(line(v, 'b-stay').pick).toMatchObject({ names: ['Sample guesthouse in Alfama'], part: true });
    expect(line(v, 'b-stay').low).toBeCloseTo((3 * 110) / 0.87 + open.low * (2 / 5), 4);
  });
  it('says when every room was priced for other nights', () => {
    const b = board();
    b.stays[0].price!.when = '2027-04-02';
    expect(line(budgetFor(b, at), 'b-stay').seenFor).toBe('2027-04-02');
    expect(line(budgetFor(board(), at), 'b-stay').seenFor).toBeUndefined();
  });
});

describe('a night away that is spent in the air', () => {
  it('needs no room, and the line says so instead of naming a night nobody pays for', () => {
    const line = (lands: number) => budgetFor(board(), { start: '2027-06-28', nights: 1, lands })!.lines.find((l) => l.key === 'b-stay')!;
    expect(line(1)).toMatchObject({ how: 'no night in a room', low: 0, high: 0 });
    expect(line(0).how).toBe('1 night, one room');
    expect(line(0).low).toBeGreaterThan(0);
  });
});

describe('better weather than now', () => {
  it('is offered only when the gain is clear, with what it is better than', () => {
    const b = board();
    const from = tripView(b, when('2027-03-10')).when;
    const s = suggestWhen(b, 6, from).find((x) => x.kind === 'weather')!;
    expect(s.already).toBeUndefined();
    expect(s.climate!.wetShare).toBeLessThan(s.than!.wetShare);
    expect(endOf(s.when) <= b.brief.windowTo).toBe(true);
    const there = suggestWhen(b, 6, tripView(b, s.when).when).find((x) => x.kind === 'weather')!;
    expect(there).toMatchObject({ already: true });
  });
});
