import { describe, expect, it } from 'vitest';
import { isClock, isWayIn, landingHour, nightWords } from './landing';
import type { TripBoardData, TripLeg, TripOption } from './types';

const flight = (key: string, over: Partial<TripOption> = {}): TripOption => ({ key, mode: 'flight', name: `Airline ${key}`, departs: '2027-05-10T09:00', arrives: '2027-05-10T23:40', pros: [], cons: [], links: [], src: ['s'], ...over });
const legs = (options: TripOption[], over: Partial<TripLeg> = {}): TripLeg[] => [
  { key: 'fly', kind: 'main', from: 'home', to: 'lisbon', fromName: 'Home', toName: 'Lisbon', options, ...over },
  { key: 'ground-lis-lisbon', kind: 'local', from: 'Lisbon Airport (LIS)', to: 'lisbon', fromName: 'Lisbon Airport (LIS)', toName: 'Lisbon', options: [] },
  { key: 'ground-porto-opo', kind: 'local', from: 'porto', to: 'Porto Airport (OPO)', fromName: 'Porto', toName: 'Porto Airport (OPO)', options: [] },
  { key: 'ground-in-lisbon', kind: 'local', from: 'lisbon', to: 'lisbon', fromName: 'Lisbon', toName: 'Lisbon', options: [] }
] as TripLeg[];
const brief = { nights: 6, origin: { key: 'home', name: 'Home' }, stops: [{ key: 'lisbon', name: 'Lisbon', nights: 4 }, { key: 'porto', name: 'Porto', nights: 2 }] } as unknown as TripBoardData['brief'];
const when = { start: '2027-05-10', nights: 6 };
const hour = (options: TripOption[], picks?: string[], hidden?: string[], trip = when) => {
  const all = legs(options);
  return landingHour({ brief, legs: all }, all[1], trip, new Set(picks), new Set(hidden));
};

describe('the hour they land', () => {
  it('is that of the first flight on the board, and says that there are others', () => {
    expect(hour([flight('a'), flight('b', { arrives: '2027-05-11T07:15' })])).toEqual({ at: '2027-05-10T23:40', flight: 'Airline a', picked: false, others: 1 });
  });

  it('is that of the flight they picked, and not of one they put away', () => {
    const two = [flight('a'), flight('b', { arrives: '2027-05-11T07:15' })];
    expect(hour(two, ['b'])).toEqual({ at: '2027-05-11T07:15', flight: 'Airline b', picked: true, others: 1 });
    expect(hour(two, [], ['a'])).toEqual({ at: '2027-05-11T07:15', flight: 'Airline b', picked: false, others: 0 });
  });

  it('is nobody\'s when the flight is one of other dates, or has no clock', () => {
    expect(hour([flight('a')], [], [], { start: '2027-05-12', nights: 6 })).toBeNull();
    expect(hour([flight('a', { departs: undefined })])).toBeNull();
    // The one they picked decides, also when it does not say.
    expect(hour([flight('a'), flight('b', { arrives: undefined })], ['b'])).toBeNull();
    expect(hour([flight('a', { mode: 'train' })])).toBeNull();
  });

  it('counts for the way into town only', () => {
    const all = legs([flight('a')]);
    expect(all.map((l) => isWayIn(l, brief))).toEqual([false, true, false, false]);
    expect(landingHour({ brief, legs: all }, all[2], when)).toBeNull();
  });

  it('knows a clock from a word', () => {
    expect(['2027-05-10T23:40', '2027-05-10T24:00', '2027-05-10', 'late', 5].map(isClock)).toEqual([true, false, false, false, false]);
  });
});

describe('what the pages say about the night', () => {
  it('gives their words with their source, for the ways one rides, and nothing else', () => {
    const ways = [
      { ...flight('bus', { mode: 'bus', name: 'Night bus', runs: 'All night, every 30 minutes' }) },
      { ...flight('metro', { mode: 'metro', name: 'Metro', runs: 'Every 6 minutes', cons: [{ text: 'The last train leaves at 1 am', src: ['guide'] }] }) },
      { ...flight('taxi', { mode: 'taxi', name: 'Taxi', cons: [{ text: 'Costs more at night', src: ['guide'] }] }) }
    ];
    expect(nightWords({ options: ways })).toEqual([
      { name: 'Night bus', text: 'All night, every 30 minutes', src: ['s'] },
      { name: 'Metro', text: 'The last train leaves at 1 am', src: ['guide'] }
    ]);
  });
});
