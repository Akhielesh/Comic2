import { describe, expect, it } from 'vitest';
import { dayOf, daysInText, daysBetween, onDay, saySince, sayDay, sayIn } from './when';
import { currencyOfPlace, placeInText, samePlace } from './places';

const NOW = new Date('2026-12-28T09:00:00');

describe('days in plain words', () => {
  it('names near days and dates far ones', () => {
    const t = '2026-12-28';
    expect([sayDay('2026-12-28', t), sayDay('2026-12-29', t), sayDay('2027-01-01', t), sayDay('2027-01-09', t), sayDay('2026-12-26', t)]).toEqual(['today', 'tomorrow', 'Friday', '9 January', 'last Saturday']);
    expect(onDay('2027-01-01', t)).toBe('on Friday');
    expect(onDay('2026-12-29', t)).toBe('tomorrow');
    expect([sayIn('2027-01-09', t), sayIn('2026-12-29', t), sayIn('2026-12-20', t)]).toEqual(['in 12 days', 'tomorrow', '8 days ago']);
  });

  it('keeps a plain day on its own calendar day', () => {
    expect(dayOf('2027-03-14')).toBe('2027-03-14');
    expect(dayOf('2027-03-14T23:30:00')).toBe('2027-03-14');
    expect(dayOf('soon')).toBeNull();
    expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2);
  });

  it('says when an earlier visit was', () => {
    expect(saySince(new Date('2026-12-28T07:00:00').toISOString(), NOW)).toBe('earlier today');
    expect(saySince(new Date('2026-12-22T07:00:00').toISOString(), NOW)).toBe('Tuesday');
  });

  it('finds the days a board name states', () => {
    expect(daysInText('Lisbon, 14 to 20 March', NOW)).toEqual({ start: '2027-03-14', end: '2027-03-20' });
    expect(daysInText('Tokyo Dec 28 - Jan 4', NOW)).toEqual({ start: '2026-12-28', end: '2027-01-04' });
    expect(daysInText('Porto 2027-05-02', NOW)).toEqual({ start: '2027-05-02' });
    expect(daysInText('Oslo 1 December', NOW)).toEqual({ start: '2026-12-01' });
    expect(daysInText('Lisbon trip', NOW)).toBeNull();
    expect(daysInText('Top 10 marketing ideas', NOW)).toBeNull();
    expect(daysInText('31 February', NOW)).toBeNull();
  });
});

describe('places', () => {
  it('knows the money of a place, and says nothing for one it does not know', () => {
    expect([currencyOfPlace('Kyoto, Japan'), currencyOfPlace('Lisbon'), currencyOfPlace('Birmingham, United Kingdom'), currencyOfPlace('Middle of nowhere')]).toEqual(['JPY', 'EUR', 'GBP', null]);
    expect(placeInText('Week in Mexico City!')).toBe('Mexico City');
    expect(placeInText('Morning')).toBeNull();
    expect(samePlace('Kyoto, Japan', 'kyoto')).toBe(true);
  });
});
