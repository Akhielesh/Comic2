// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sunDay } from '../../server/src/lib/geo/sun.js';
import { moonAt, moonHeight, moonTimes, nextMoon, sunHeight, sunTimes } from './sky.js';

const MIN = 60_000;
const at = (iso: string) => Date.parse(iso);

describe('the sun', () => {
  it('stands where the seasons put it at noon', () => {
    // 20 March 2026, equinox: at the equator the sun is overhead; in Oslo (59.9 N) it is 30 degrees up.
    expect(sunHeight(at('2026-03-20T12:07:00Z'), 0, 0)).toBeGreaterThan(89);
    expect(sunHeight(at('2026-03-20T11:24:00Z'), 59.9, 10.75)).toBeCloseTo(30.1, 0);
    expect(sunHeight(at('2026-12-21T22:00:00Z'), 59.9, 10.75)).toBeLessThan(-30);
  });

  it('rises and sets within two minutes of the times the server works out', () => {
    for (const [lat, lng, day] of [[45.76, 4.84, '2026-06-21'], [35.68, 139.69, '2026-12-30'], [-33.87, 151.21, '2026-03-01']] as const) {
      const sun = sunDay(lat, lng, day);
      const found = sunTimes(sun.noon - 12 * 60 * MIN, sun.noon + 12 * 60 * MIN, lat, lng);
      expect(Math.abs(found.find((c) => c.up)!.at - sun.sunrise!)).toBeLessThan(2 * MIN);
      expect(Math.abs(found.find((c) => !c.up)!.at - sun.sunset!)).toBeLessThan(2 * MIN);
    }
  });

  it('does not set in Tromso in June', () => {
    expect(sunTimes(at('2026-06-20T00:00:00Z'), at('2026-06-22T00:00:00Z'), 69.65, 18.96)).toEqual([]);
  });
});

describe('the moon', () => {
  it('is new at the solar eclipse and full at the lunar eclipse of 2026', () => {
    expect(moonAt(at('2026-08-12T17:46:00Z'))).toMatchObject({ name: 'New moon' });
    expect(moonAt(at('2026-08-12T17:46:00Z')).lit).toBeLessThan(0.005);
    expect(moonAt(at('2026-03-03T11:34:00Z'))).toMatchObject({ name: 'Full moon' });
    expect(moonAt(at('2026-03-03T11:34:00Z')).lit).toBeGreaterThan(0.995);
  });

  it('grows after new and shrinks after full', () => {
    expect(moonAt(at('2026-08-17T12:00:00Z'))).toMatchObject({ growing: true, name: 'Young crescent' });
    expect(moonAt(at('2026-03-06T12:00:00Z'))).toMatchObject({ growing: false, name: 'Just past full' });
  });

  it('finds the next full moon and the next new moon', () => {
    expect(Math.abs(nextMoon(at('2026-02-20T00:00:00Z'), 180) - at('2026-03-03T11:38:00Z'))).toBeLessThan(60 * MIN);
    expect(Math.abs(nextMoon(at('2026-08-01T00:00:00Z'), 0) - at('2026-08-12T17:37:00Z'))).toBeLessThan(60 * MIN);
  });

  it('is up at night when it is full, and crosses the horizon where moonTimes says', () => {
    // Full on 3 March 2026: up at midnight in Lyon.
    expect(moonHeight(at('2026-03-03T00:00:00Z'), 45.76, 4.84)).toBeGreaterThan(30);
    const { rise, set } = moonTimes(at('2026-03-03T12:00:00Z'), at('2026-03-04T12:00:00Z'), 45.76, 4.84);
    expect(moonHeight(rise!, 45.76, 4.84)).toBeCloseTo(-0.83, 0);
    expect(set! - rise!).toBeGreaterThan(9 * 60 * MIN);
  });
});
