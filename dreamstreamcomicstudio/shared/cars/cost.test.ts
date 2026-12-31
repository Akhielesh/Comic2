import { describe, expect, it } from 'vitest';
import { at, byCost, changesOver, changeWords, dollars, gallonsPerMile, keepCost, leadFuel, movePrices, paysBack, running, yearCost, type CarUse, type Driving, type Runner } from './cost.js';

const GAS: CarUse = { fuel: 'regular', mpg: { city: 25, highway: 35, combined: 28 } };
const HYBRID: CarUse = { fuel: 'regular', mpg: { city: 45, highway: 40, combined: 42 } };
const PREMIUM: CarUse = { fuel: 'premium', mpg: { city: 25, highway: 35, combined: 28 } };
const ELECTRIC: CarUse = { kwh: { city: 25, highway: 33, combined: 28 } };
const PLUG: CarUse = { fuel: 'regular', mpg: { city: 40, highway: 36, combined: 38 }, kwh: { city: 34, highway: 40, combined: 36 }, electricShare: 0.6 };
const D: Driving = { miles: 12_000, city: 0.5, fuel: { regular: 3, premium: 3.8, diesel: 4 }, power: 0.16 };

describe('a year of fuel', () => {
  it('mixes town and highway by distance, not by averaging the mpg', () => {
    expect(gallonsPerMile(GAS.mpg, 0.5)).toBeCloseTo(0.5 / 25 + 0.5 / 35, 10);
    expect(running(GAS, D).cost).toBeCloseTo(12_000 * (0.5 / 25 + 0.5 / 35) * 3, 6);
    // The official combined figure is the same sum at 55 percent town.
    expect(1 / gallonsPerMile({ city: 27, highway: 32, combined: 29 }, 0.55)!).toBeCloseTo(29, 0);
  });
  it('charges an electric car for its electricity', () => {
    expect(running(ELECTRIC, D)).toMatchObject({ gallons: 0, kwh: expect.closeTo(3_480, 6) as number });
    expect(running(ELECTRIC, D).cost).toBeCloseTo(556.8, 6);
  });
  it('splits a plug-in hybrid by the tested share, or by the person’s own', () => {
    const tested = running(PLUG, D);
    expect(tested.kwh).toBeCloseTo(12_000 * 0.6 * 0.37, 6);
    expect(tested.gallons).toBeCloseTo(12_000 * 0.4 * (0.5 / 40 + 0.5 / 36), 6);
    expect(running(PLUG, { ...D, electricShare: 1 }).gallons).toBe(0);
    expect(running(PLUG, { ...D, electricShare: 0 }).kwh).toBe(0);
  });
  it('counts the gas some plug-in hybrids burn on their electric miles', () => {
    const mixed: CarUse = { ...PLUG, mixes: true, electricGas: { city: 0.6, highway: 0.4, combined: 0.5 } };
    expect(running(mixed, { ...D, electricShare: 1 }).gallons).toBeCloseTo(12_000 * 0.005, 6);
    expect(running(mixed, D).gallons).toBeCloseTo(12_000 * (0.4 * (0.5 / 40 + 0.5 / 36) + 0.6 * 0.005), 6);
    expect(running(mixed, { ...D, electricShare: 0 }).gallons).toBeCloseTo(running(PLUG, { ...D, electricShare: 0 }).gallons, 6);
    // It burns some and nobody lists how much: no sum, and not a sum without it.
    expect(running({ ...PLUG, mixes: true }, D)).toMatchObject({ cost: null, why: expect.stringContaining('burns gas on its electric miles') });
  });
  it('uses the combined figure when the other two are missing', () => expect(running({ fuel: 'regular', mpg: { city: 0, highway: 0, combined: 30 } }, D).cost).toBeCloseTo(1_200, 6));
  it('is nothing at no miles', () => expect(running(GAS, { ...D, miles: 0 }).cost).toBe(0));
  it('never makes up a missing figure', () => {
    expect(running({}, D)).toMatchObject({ cost: null, why: 'no official fuel use' });
    expect(running(GAS, { ...D, fuel: {} })).toMatchObject({ cost: null, why: 'no price for regular gas' });
    expect(running(ELECTRIC, { ...D, power: undefined })).toMatchObject({ cost: null, why: 'no price for electricity' });
    expect(running({ ...PLUG, electricShare: undefined }, D).cost).toBeNull();
    expect(running({ mpg: GAS.mpg }, D)).toMatchObject({ cost: null, why: 'no price for its fuel' });
  });
  it('adds only what the person typed', () => {
    expect(yearCost(GAS, D, { yearly: 900 })! - yearCost(GAS, D)!).toBe(900);
    expect(keepCost(GAS, D, { price: 20_000 }, 5)).toBeCloseTo(yearCost(GAS, D)! * 5 + 20_000, 6);
  });
});

describe('moving a price', () => {
  it('keeps premium as much dearer as it was', () => expect(movePrices(D.fuel, 'regular', 3.5)).toEqual({ regular: 3.5, premium: 4.3, diesel: 4.5 }));
  it('never goes under zero, and sets a price that was missing', () => {
    expect(movePrices({ regular: 3, diesel: 2 }, 'regular', 0.5).diesel).toBe(0);
    expect(movePrices({ diesel: 4 }, 'regular', 3)).toEqual({ diesel: 4, regular: 3 });
  });
  it('stands for the fuel most of them burn', () => {
    expect(leadFuel([PREMIUM, GAS, HYBRID])).toBe('regular');
    expect(leadFuel([PREMIUM, GAS])).toBe('regular');
    expect(leadFuel([ELECTRIC])).toBeNull();
  });
});

describe('where the cheaper car changes', () => {
  const cars = (...uses: [string, CarUse, Runner['typed']?][]): Runner[] => uses.map(([id, use, typed]) => ({ id, use, ...(typed ? { typed } : {}) }));
  it('finds the gas price at which a gas car beats an electric one, exactly', () => {
    const both = cars(['gas', GAS], ['ev', ELECTRIC]);
    const [c] = changesOver(both, D, 'fuel', 3, [0.5, 8], 'regular');
    expect(c).toMatchObject({ from: 'ev', to: 'gas', way: 'down' });
    const there = at(D, 'fuel', c.value, 'regular');
    expect(yearCost(GAS, there)).toBeCloseTo(yearCost(ELECTRIC, there)!, 1);
    expect(byCost(both, at(D, 'fuel', c.value - 0.05, 'regular'))[0].id).toBe('gas');
    expect(byCost(both, at(D, 'fuel', c.value + 0.05, 'regular'))[0].id).toBe('ev');
    expect(changeWords(c, 'regular')).toMatch(/^when regular gas costs less than \$1\.\d\d a gallon$/);
  });
  it('finds the miles that pay for a dearer year', () => {
    const [c] = changesOver(cars(['gas', GAS], ['hybrid', HYBRID, { yearly: 300 }]), { ...D, miles: 5_000 }, 'miles', 5_000, [0, 40_000], 'regular');
    expect(c).toMatchObject({ from: 'gas', to: 'hybrid', way: 'up' });
    expect(c.value).toBeCloseTo(300 / (3 * (gallonsPerMile(GAS.mpg, 0.5)! - gallonsPerMile(HYBRID.mpg, 0.5)!)), 3);
  });
  it('finds nothing where one is always cheaper, and nothing for one car', () => {
    expect(changesOver(cars(['gas', GAS], ['hybrid', HYBRID]), D, 'miles', 12_000, [1, 40_000], 'regular')).toEqual([]);
    expect(changesOver(cars(['gas', GAS]), D, 'fuel', 3, [0.5, 8], 'regular')).toEqual([]);
    expect(changesOver(cars(['gas', GAS], ['same', GAS]), D, 'fuel', 3, [0.5, 8], 'regular')).toEqual([]);
    expect(changesOver(cars(['a', {}], ['b', {}]), D, 'fuel', 3, [0.5, 8], 'regular')).toEqual([]);
  });
  it('gives the nearest of several, one each way', () => {
    const three = cars(['gas', GAS, { yearly: 0 }], ['hybrid', HYBRID, { yearly: 250 }], ['ev', ELECTRIC, { yearly: 700 }]);
    const found = changesOver(three, D, 'miles', 12_000, [0, 60_000], 'regular');
    expect(found.length).toBeLessThanOrEqual(2);
    for (const c of found) {
      const past = at(D, 'miles', c.value + (c.way === 'up' ? 50 : -50), 'regular');
      expect(byCost(three, past)[0].id).toBe(c.to);
      const before = at(D, 'miles', c.value + (c.way === 'up' ? -50 : 50), 'regular');
      expect(byCost(three, before)[0].id).toBe(c.from);
    }
  });
});

describe('paying itself back', () => {
  const pair = (a?: number, b?: number): [Runner, Runner] => [{ id: 'gas', use: GAS, typed: { price: a } }, { id: 'hybrid', use: HYBRID, typed: { price: b } }];
  it('counts the years', () => {
    const got = paysBack(...pair(24_000, 26_000), D)!;
    expect(got.dearer).toBe('hybrid');
    expect(got.years).toBeCloseTo(2_000 / (yearCost(GAS, D)! - yearCost(HYBRID, D)!), 6);
  });
  it('says nothing without two prices, or when it never does', () => {
    expect(paysBack(...pair(24_000), D)).toBeNull();
    expect(paysBack(...pair(26_000, 24_000), D)).toBeNull();
    expect(paysBack(...pair(24_000, 24_000), D)).toBeNull();
  });
});

it('writes whole dollars', () => expect(dollars(1234.5)).toBe('$1,235'));
