import { describe, expect, it } from 'vitest';
import { isLentPicture, isLentSource, keptTrip, lentLegs, withoutLent, type LentWay } from './lent';
import { withLent } from './lentBack';
import { sampleTripBoard } from './sample';
import type { TripBoardData, TripOption } from './types';

const source = (key: string, credit?: string) => ({ key, url: `https://example.org/${key}`, title: key, site: 'example.org', snippet: `Words of ${key}`, readAt: '2026-12-01T00:00:00Z', ...(credit ? { credit } : {}) });
const option = (over: Partial<TripOption>): TripOption => ({ key: 'o', mode: 'train', name: 'Sample line', pros: [], cons: [], links: [{ label: 'Route', provider: 'Google Maps', template: 'https://www.google.com/maps/dir/?api=1' }], src: ['page'], ...over });
const board = (options: TripOption[], over: Partial<TripBoardData> = {}): TripBoardData =>
  ({ v: 1, tripId: 't', runId: 'r', stays: [], food: [], sights: [], photos: [], sources: [source('maps', 'Google Maps'), source('page')], legs: [{ key: 'ground-a-b', from: 'a', to: 'b', fromName: 'A', toName: 'B', kind: 'between', options }], ...over }) as unknown as TripBoardData;
const lent = option({ key: 'lent', src: ['maps'], minutes: 180, minutesBasis: 'live', stops: 1, runs: 'Every 30 minutes', price: { low: 20, currency: 'EUR', per: 'person', basis: 'live', src: ['maps'] }, pros: [{ text: 'Fastest of these', src: ['maps'] }], cons: [{ text: 'Strikes are common', src: ['page'] }] });

describe('what a service only lends', () => {
  it('knows it by its credit', () => {
    expect(isLentSource({ credit: 'Google Maps' })).toBe(true);
    expect(isLentSource({ credit: 'OpenStreetMap contributors, ODbL' })).toBe(false);
    expect(isLentSource({})).toBe(false);
    expect(isLentPicture({ credit: 'Photo: A Person, Google Maps' })).toBe(true);
    expect(isLentPicture({ credit: 'Photo: A Person, CC BY 4.0' })).toBe(false);
  });

  it('leaves a board without any as it is', () => {
    const b = board([option({ minutes: 90 })], { sources: [source('page')] as TripBoardData['sources'] });
    expect(withoutLent(b)).toBe(b);
    expect(lentLegs(b)).toEqual([]);
  });

  it('leaves a copy that was kept before as it is, so a chat that is saved again does not change', () => {
    const kept = withoutLent(board([lent, option({ key: 'own', minutes: 90 })]));
    expect(withoutLent(kept)).toBe(kept);
  });

  it('hands back what is no trip, and a damaged one, as it came', () => {
    for (const odd of [null, 'x', { v: 1 }, { ...board([lent]), legs: [{}] }, { ...board([lent]), photos: undefined }]) expect(keptTrip(odd)).toBe(odd);
    expect(JSON.stringify(keptTrip(board([lent])))).not.toContain('180');
  });

  it('keeps the key, the name and the link, and nothing the service said', () => {
    const kept = withoutLent(board([lent, option({ key: 'own', minutes: 90 })]));
    const [a, own] = kept.legs[0].options;
    expect(a).toEqual({ key: 'lent', mode: 'train', name: 'Sample line', links: lent.links, src: ['maps'], pros: [], cons: lent.cons, lent: 'away' });
    expect(own.minutes).toBe(90);
    expect(kept.sources.find((s) => s.key === 'maps')).toEqual({ ...source('maps', 'Google Maps'), snippet: undefined });
    expect(JSON.stringify(kept)).not.toMatch(/Words of maps|180|Every 30/);
    expect(lentLegs(kept)).toEqual(['ground-a-b']);
  });

  it('keeps a price another page gave, and says in the budget what is no longer counted', () => {
    const line = { key: 'l', label: 'A to B', low: 20, high: 20, basis: 'live', how: '1 person', scales: 'fixed', src: ['maps'] };
    const kept = withoutLent(board([{ ...lent, price: { ...lent.price!, src: ['page'] } }], { budget: { currency: 'EUR', lines: [line], missing: ['Food'] } } as unknown as Partial<TripBoardData>));
    expect(kept.legs[0].options[0].price?.low).toBe(20);
    expect(kept.budget).toEqual({ currency: 'EUR', lines: [], missing: ['Food', 'A to B: the fare is not kept'] });
  });

  it('does not keep the clocks, the numbers and the waits either', () => {
    const kept = withoutLent(board([{ ...lent, mode: 'flight', departs: '2027-06-28T16:30', arrives: '2027-06-29T10:00', flights: ['UA64'], layovers: [{ at: 'EWR', minutes: 135 }] }]));
    expect(JSON.stringify(kept.legs)).not.toMatch(/16:30|10:00|UA64|EWR/);
  });

  it('drops a lent picture and keeps the place', () => {
    const image = { url: 'https://example.org/p.jpg', alt: 'p', credit: 'Photo: Google', pageUrl: 'https://example.org/' };
    const kept = withoutLent(board([], { sights: [{ key: 's', name: 'Tower', image }], photos: [image] } as unknown as Partial<TripBoardData>));
    expect(kept.sights).toEqual([{ key: 's', name: 'Tower' }]);
    expect(kept.photos).toEqual([]);
  });

  it('puts the answer back on the way with the same name, and never guesses between two', () => {
    const kept = withoutLent(board([lent, { ...lent, key: 'other', name: 'Other line' }]));
    expect(withLent(kept, null).legs[0].options.map((o) => o.lent)).toEqual(['asking', 'asking']);
    const back = withLent(kept, [{ key: 'ground-a-b', ways: [{ mode: 'train', name: 'sample LINE', minutes: 175, stops: 0, basis: 'live' }, { mode: 'train', name: 'Third line', minutes: 60, basis: 'live' }] }]);
    expect(back.legs[0].options[0]).toMatchObject({ key: 'lent', minutes: 175, minutesBasis: 'live', stops: 0 });
    expect(back.legs[0].options[0].lent).toBeUndefined();
    expect(back.legs[0].options[1]).toMatchObject({ lent: 'away' });
    expect(withLent(kept, []).legs[0].options[0].lent).toBe('away');
  });

  it('counts a fare that is back on the board, and says what still is not there', () => {
    const b = sampleTripBoard();
    b.sources.push(source('s-goo', 'Google Maps') as TripBoardData['sources'][number]);
    const train = b.legs[1].options[0];
    Object.assign(train, { src: ['s-goo'], price: { ...train.price!, src: ['s-goo'] } });
    b.budget = { currency: 'USD', missing: ['Food'], lines: [{ ...b.budget!.lines[0], key: 'flights' }, { ...b.budget!.lines[2], key: 'way-1', src: ['s-goo'] }, { ...b.budget!.lines[1], key: 'stays' }] };
    const kept = withoutLent(b);
    expect(kept.budget!.lines.map((l) => l.key)).toEqual(['flights', 'stays']);
    const said = (way?: Partial<LentWay>) => withLent(kept, [{ key: 'leg-lis-opo', ways: way ? [{ mode: 'train', name: 'Alfa Pendular', minutes: 180, basis: 'live', ...way }] : [] }]).budget!;
    const back = said({ price: { low: 30, high: 45, currency: 'EUR', per: 'person', basis: 'live', covers: 'one way' } });
    expect(back.lines.map((l) => [l.key, l.label, Math.round(l.low), Math.round(l.high)])).toEqual([['flights', 'Flights', 1360, 1640], ['way-1', 'Lisbon to Porto', 69, 103], ['stays', 'Rooms', 760, 1100]]);
    expect(back.missing).toEqual(['Food']);
    // It answered, without a fare.
    expect(said({}).missing).toEqual(['Food', 'Lisbon to Porto by Alfa Pendular: no price was found']);
    // Nobody answered, or nobody was asked yet: it stays what is not kept.
    for (const none of [said(), withLent(kept, null).budget!]) expect(none).toEqual(kept.budget);
  });

  it('puts every fare back in its own line, also the one back to the town the flight home leaves from', () => {
    const b = sampleTripBoard();
    b.sources.push(source('s-goo', 'Google Maps') as TripBoardData['sources'][number]);
    const [out, on, home] = b.legs;
    const [lisbon, porto] = b.brief.stops;
    const faro = { ...porto, key: 'faro', name: 'Faro' };
    b.brief.stops = [lisbon, porto, faro];
    const ride = (key: string, from: typeof porto, to: typeof porto, src: string) => ({ ...on, key, from: from.key, to: to.key, fromName: from.name, toName: to.name, options: [{ ...on.options[0], key: `${key}-train`, src: [src], price: { ...on.options[0].price!, src: [src] } }] });
    b.legs = [out, ride('one', lisbon, porto, 's-goo'), ride('two', porto, faro, 's-rail'), ride('three', faro, lisbon, 's-goo'), { ...home, from: lisbon.key, fromName: lisbon.name }];
    const [fly, stay, train] = b.budget!.lines;
    const line = (key: string, label: string, src: string) => ({ ...train, key, label, src: [src] });
    b.budget = { currency: 'USD', missing: [], lines: [{ ...fly, key: 'flights' }, line('way-1', 'Lisbon to Porto', 's-goo'), line('way-2', 'Porto to Faro', 's-rail'), line('way-3', 'Faro to Lisbon', 's-goo'), { ...stay, key: 'stays' }] };
    const kept = withoutLent(b);
    expect(kept.budget!.lines.map((l) => l.key)).toEqual(['flights', 'way-2', 'stays']);
    const ways: LentWay[] = [{ mode: 'train', name: 'Alfa Pendular', minutes: 180, basis: 'live', price: { low: 30, currency: 'EUR', per: 'person', basis: 'live', covers: 'one way' } }];
    const { lines, missing } = withLent(kept, [{ key: 'one', ways }, { key: 'three', ways }]).budget!;
    expect(lines.map((l) => [l.key, l.label])).toEqual(b.budget.lines.map((l) => [l.key, l.label]));
    expect(missing).toEqual([]);
  });

  it('puts one fare back when the same way is made twice and only one of them was lent, and names a missing rate', () => {
    const b = sampleTripBoard();
    b.sources.push(source('s-goo', 'Google Maps') as TripBoardData['sources'][number]);
    const [out, on] = b.legs;
    const [lisbon, porto] = b.brief.stops;
    b.brief.stops = [lisbon, porto, { ...lisbon, key: 'lisbon-2' }, { ...porto, key: 'porto-2' }];
    const ride = (key: string, from: string, to: string, src: string) => ({ ...on, key, from, to, options: [{ ...on.options[0], key: `${key}-train`, src: [src], price: { ...on.options[0].price!, src: [src] } }] });
    b.legs = [out, ride('one', 'lisbon', 'porto', 's-rail'), ride('three', 'lisbon-2', 'porto-2', 's-goo')];
    const [fly, , train] = b.budget!.lines;
    b.budget = { currency: 'USD', missing: [], lines: [{ ...fly, key: 'flights' }, { ...train, key: 'way-1' }, { ...train, key: 'way-3', src: ['s-goo'] }] };
    const kept = withoutLent(b);
    const answer = [{ key: 'three', ways: [{ mode: 'train' as const, name: 'Alfa Pendular', minutes: 180, basis: 'live' as const, price: { low: 30, currency: 'EUR', per: 'person' as const, basis: 'live' as const, covers: 'one way' } }] }];
    expect(withLent(kept, answer).budget).toMatchObject({ lines: [{ key: 'flights' }, { key: 'way-1' }, { key: 'way-3' }], missing: [] });
    expect(withLent({ ...kept, rates: [] }, answer).budget!.missing).toEqual(['Lisbon to Porto: priced in EUR, and no exchange rate was found']);
  });

  it('gives a taxi the time of the road it takes', () => {
    const kept = withoutLent(board([option({ key: 'taxi', mode: 'taxi', name: 'Taxi', minutes: 40, src: ['page', 'maps'], price: { low: 30, currency: 'EUR', per: 'ride', basis: 'published', src: ['page'] } })]));
    const back = withLent(kept, [{ key: 'ground-a-b', ways: [{ mode: 'car', name: 'Drive', minutes: 38, km: 31, basis: 'estimate' }] }]);
    expect(back.legs[0].options[0]).toMatchObject({ minutes: 38, km: 31, minutesBasis: 'estimate', price: { low: 30 } });
  });
});
