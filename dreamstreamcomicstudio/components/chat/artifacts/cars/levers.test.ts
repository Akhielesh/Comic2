import { describe, expect, it } from 'vitest';
import { CAR_SAMPLES } from '../../gallery/carDemos';
import { readAdded, carArgs, carArgsWith } from './carArgs';
import { priceSpan, readNumber } from './levers';

describe('numbers as people type them', () => {
  it('reads both ways of writing a decimal and a thousand', () => {
    expect(['3.19', '1,85', '12,000', '12 000', '$1,240.50', '55%', '1.234,5'].map(readNumber)).toEqual([3.19, 1.85, 12000, 12000, 1240.5, 55, 1.2345]);
    expect(['', 'abc', '-', '.'].map(readNumber)).toEqual([null, null, null, null]);
  });
  it('keeps a price inside its scale, whatever the money is worth', () => {
    expect(priceSpan(3.2, [1.5, 7, 0.05])).toEqual([1.5, 7, 0.05]);
    for (const price of [0.17, 1.75, 9.4, 171, 23_500]) {
      const [lo, hi, step] = priceSpan(price);
      expect(lo).toBeLessThan(price);
      expect(hi).toBeGreaterThan(price * 1.5);
      expect((hi - lo) / step).toBeLessThan(200);
      expect((hi - lo) / step).toBeGreaterThan(40);
    }
  });
});

describe('a car typed on the card', () => {
  it('is a VIN, a name, or a reason', () => {
    expect(readAdded('1M8GDM9AXKP042788')).toEqual({ vin: '1M8GDM9AXKP' });
    expect(readAdded('  2022  Mazda CX-5 ')).toEqual({ car: '2022 Mazda CX-5' });
    expect(readAdded('1M8GDM9A1KP042788')).toMatchObject({ why: expect.stringContaining('wrong') });
    expect(readAdded('?!')).toMatchObject({ why: expect.any(String) });
    expect(readAdded('')).toBeNull();
  });
  it('asks for the same cars again, with one thing changed', () => {
    const { three } = CAR_SAMPLES;
    const again = carArgsWith(three.cars, three.cars[1].id, { year: 2020, version_id: undefined });
    expect(again.map((c) => c.model)).toEqual(['Pilgrim', 'Linden', 'Arc']);
    expect(again[1]).toEqual({ make: 'Castra', model: 'Linden', year: 2020, version: 'Hybrid' });
    expect(carArgs({ ...three.cars[0], yearOurs: true })).not.toHaveProperty('year');
  });
});
