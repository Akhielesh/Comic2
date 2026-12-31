import { describe, expect, it } from 'vitest';
import { changeWords } from './cost';
import { dollars, economyUnit, fuelPriceWords, milesWords, shownDistance, shownEconomy, shownPower, typedDistance, typedEconomy, typedFuel, typedPower, unitPrice, unitsFor, US_UNITS } from './units';

const fr = unitsFor({ outside: 'France', place: 'FR', money: 'EUR' });
const gb = unitsFor({ outside: 'the United Kingdom', place: 'GB', money: 'GBP' });

describe('miles and gallons in the US, and what people use elsewhere', () => {
  it('picks the units by the place', () => {
    expect(unitsFor({ place: 'US' })).toEqual(US_UNITS);
    expect(fr).toEqual({ km: true, litres: true, money: 'EUR' });
    expect(gb).toEqual({ km: false, litres: true, money: 'GBP' });
  });
  it('shows a figure and reads the same figure back', () => {
    for (const u of [US_UNITS, fr, gb]) {
      expect(typedDistance(shownDistance(12_000, u), u)).toBeCloseTo(12_000);
      expect(typedEconomy(shownEconomy(30, u), u)).toBeCloseTo(30, 0);
      expect(typedPower(shownPower(28, u), u)).toBeCloseTo(28, 0);
    }
  });
  it('turns 30 mpg into 7.8 litres per 100 km and 36 UK mpg', () => {
    expect([shownEconomy(30, fr), economyUnit(fr)]).toEqual([7.8, 'litres per 100 km']);
    expect([shownEconomy(30, gb), economyUnit(gb)]).toEqual([36, 'mpg (UK gallons)']);
  });
  it('writes money and distance as they are read there', () => {
    expect([dollars(1239.6), dollars(1239.6, gb), dollars(-0.2)]).toEqual(['$1,240', '£1,240', '$0']);
    expect([unitPrice(3.194), unitPrice(171.4, { ...fr, money: 'JPY' })]).toEqual(['$3.19', '¥171']);
    expect(fuelPriceWords(typedFuel(1.72, fr), fr)).toBe('€1.72 a litre');
    expect([milesWords(12_000), milesWords(12_000, fr)]).toEqual(['12,000 miles', '19,312 km']);
  });
  it('says where the cheaper one changes in the same units', () => {
    expect(changeWords({ lever: 'miles', value: 9_321, from: 'a', to: 'b', way: 'up' }, 'regular', fr)).toBe('above 15,000 km a year');
    expect(changeWords({ lever: 'fuel', value: typedFuel(1.2, fr), from: 'a', to: 'b', way: 'down' }, 'regular', fr)).toBe('when regular gas costs less than €1.20 a litre');
  });
});
