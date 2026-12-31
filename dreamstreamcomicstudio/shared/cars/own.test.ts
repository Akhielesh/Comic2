import { describe, expect, it } from 'vitest';
import type { CarChooserArtifact } from '../../apiTypes';
import { blankData } from '../board/data/shapes';
import { USUAL_CITY, USUAL_MILES } from './cost';
import { pickedIn, saveCar, saveDriving, setupFor, typedFor, USUAL_KEEP, type Moved } from './own';
import { LITRES, unitsFor, US_UNITS } from './units';

const checkedAt = '2026-06-01T12:00:00.000Z';
const today = '2026-06-02';
const now = new Date('2026-06-02T09:00:00.000Z');
const card = (over: Partial<CarChooserArtifact> = {}): CarChooserArtifact => ({
  id: 'x', checkedAt, driving: {}, prices: { fuel: { regular: 3, premium: 3.8 }, power: 0.17 },
  cars: [{ id: 'a', make: 'Aurelo', model: 'Pilgrim', year: 2021, years: [], checks: [], use: { id: '1', version: 'Pilgrim', url: 'https://www.fueleconomy.gov/', fuel: 'regular', mpg: { city: 28, highway: 34, combined: 30 } } }],
  ...over
});
const keep = (d: CarChooserArtifact, moved: Moved, data = blankData('driving')) => saveDriving(data, moved, setupFor(d, data, moved, today), unitsFor(d), now, today);

describe('where the sliders stand', () => {
  it('starts at the official test and the published prices', () => {
    const s = setupFor(card(), undefined, {}, today);
    expect(s).toMatchObject({ driving: { miles: USUAL_MILES, city: USUAL_CITY, fuel: { regular: 3, premium: 3.8 }, power: 0.17 }, keep: USUAL_KEEP, lead: 'regular', mine: { fuel: false, power: false } });
  });

  it('takes what was said for this card over what was set on an older one', () => {
    const old = { ...blankData('driving'), me: [{ id: 'me', miles: 8_000, city: 0.2, at: '2026-05-01T00:00:00.000Z' }] };
    expect(setupFor(card({ driving: { miles: 22_000 } }), old, {}, today).driving).toMatchObject({ miles: 22_000, city: 0.2 });
  });

  it('takes what was moved after the card was made over what was said', () => {
    const d = card({ driving: { miles: 22_000 } });
    expect(setupFor(d, keep(d, { miles: 9_000 }), {}, today).driving.miles).toBe(9_000);
  });

  it('keeps a price only when it was moved, moves the other fuels with it, and drops it when it is old', () => {
    const plain = keep(card(), { miles: 9_000 });
    expect(plain.me[0].fuel).toBeUndefined();
    const priced = keep(card(), { fuel: 3.5 });
    expect(setupFor(card(), priced, {}, today)).toMatchObject({ driving: { fuel: { regular: 3.5, premium: 4.3 } }, mine: { fuel: true, power: false } });
    expect(setupFor(card(), priced, {}, '2026-12-30').driving.fuel.regular).toBe(3);
  });

  it('goes back to the published price', () => {
    const priced = keep(card(), { fuel: 3.5, power: 0.4 });
    const s = setupFor(card(), priced, { fuel: null, power: null }, today);
    expect(s).toMatchObject({ driving: { fuel: { regular: 3 }, power: 0.17 }, mine: { fuel: false, power: false } });
    expect(saveDriving(priced, { fuel: null, power: null }, s, US_UNITS, now, today).me[0]).not.toHaveProperty('fuel');
  });

  it('never mixes two kinds of money', () => {
    const abroad = card({ outside: 'France', place: 'FR', money: 'EUR', prices: { fuel: {} } });
    const priced = keep(abroad, { fuel: 1.8 * LITRES });
    expect(setupFor(abroad, priced, {}, today).driving.fuel).toMatchObject({ regular: 1.8 * LITRES, diesel: 1.8 * LITRES });
    expect(setupFor(card(), priced, {}, today).driving.fuel.regular).toBe(3);
  });
});

describe('what was typed for a car', () => {
  const car = { id: 'a', name: '2021 Aurelo Pilgrim' };
  it('keeps it, reads it back in the same money, and forgets an empty row', () => {
    const one = saveCar(blankData('driving'), car, { price: 21_000 }, US_UNITS, today);
    expect(typedFor(one, US_UNITS)).toEqual({ a: { price: 21_000 } });
    expect(typedFor(one, { km: true, litres: true, money: 'EUR' })).toEqual({ a: {} });
    expect(saveCar(one, car, { price: undefined }, US_UNITS, today).cars).toEqual([]);
  });

  it('counts with a typed fuel use only where no agency lists one', () => {
    const bare = { ...card().cars[0], id: 'b', use: undefined };
    const d = card({ cars: [bare] });
    const data = saveCar(blankData('driving'), { id: 'b', name: 'B' }, { mpg: 40 }, US_UNITS, today);
    expect(setupFor(d, data, {}, today).lead).toBe('regular');
    expect(setupFor(d, undefined, {}, today).lead).toBeNull();
  });

  it('remembers the one that was picked', () => {
    const data = saveCar(blankData('driving'), car, { pick: true }, US_UNITS, today);
    expect([pickedIn(data, ['a']), pickedIn(data, ['z'])]).toEqual(['a', undefined]);
  });
});
