import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetMetnoDays, getMetnoDays, wholeMetnoDays } from './metno.js';

// Entries in the shape of Locationforecast 2.0 "complete" (docs.api.met.no/doc/locationforecast/datamodel): one entry an
// hour with next_1_hours, later one every six hours with next_6_hours and its own highest and lowest temperature.

const H = 3_600_000;
type Entry = Parameters<typeof wholeMetnoDays>[0][number];
const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '');

const hourly = (from: string, hours: number, temp: (hour: number) => number, chance?: number): Entry[] =>
  Array.from({ length: hours }, (_, i) => {
    const at = Date.parse(from) + i * H;
    return {
      time: iso(at),
      data: {
        instant: { details: { air_temperature: temp(new Date(at).getUTCHours()) } },
        next_1_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 0, ...(chance !== undefined ? { probability_of_precipitation: chance } : {}) } }
      }
    } as Entry;
  });
const blocks = (from: string, count: number, opts: { chance?: (i: number) => number | undefined } = {}): Entry[] =>
  Array.from({ length: count }, (_, i) => {
    const chance = opts.chance ? opts.chance(i) : 30;
    return {
      time: iso(Date.parse(from) + i * 6 * H),
      data: {
        instant: { details: { air_temperature: 10 } },
        next_6_hours: { summary: { symbol_code: 'lightrain' }, details: { air_temperature_max: 19, air_temperature_min: 6, precipitation_amount: 1, ...(chance !== undefined ? { probability_of_precipitation: chance } : {}) } }
      }
    } as Entry;
  });

describe('wholeMetnoDays', () => {
  it('leaves out the day that has already begun and the one that is cut off', () => {
    // From 15:00 on the 1st: that day is not whole. Then the 2nd, and half of the 3rd.
    const days = wholeMetnoDays(hourly('2026-06-01T15:00:00Z', 9 + 24 + 12, (h) => h, 20), 0, 'UTC');
    expect(days).toEqual([{ date: '2026-06-02', highC: 23, lowC: 0, rainChance: 20, code: 3 }]);
  });

  it('uses the highest and lowest temperature of a block, not only the figure it starts with', () => {
    expect(wholeMetnoDays(blocks('2026-06-04T00:00:00Z', 5), 0, 'UTC')).toEqual([{ date: '2026-06-04', highC: 19, lowC: 6, rainChance: 30, code: 61 }]);
  });

  it('follows the clock of the place', () => {
    // Midnight in Lima is 05:00 UTC, so a day there runs from 05:00 to 05:00.
    const days = wholeMetnoDays(hourly('2026-06-01T05:00:00Z', 25, (h) => (h === 4 ? -5 : 12)), -77, 'America/Lima');
    expect(days).toMatchObject([{ date: '2026-06-01', lowC: -5, highC: 12 }]);
    // Without a zone, the sun decides.
    expect(wholeMetnoDays(hourly('2026-06-01T05:00:00Z', 25, () => 12), -77)[0].date).toBe('2026-06-01');
  });

  it('says no chance of rain when a part of the day has none, instead of zero', () => {
    const [day] = wholeMetnoDays(blocks('2026-06-04T00:00:00Z', 5, { chance: (i) => (i === 2 ? undefined : 10) }), 0, 'UTC');
    expect(day).not.toHaveProperty('rainChance');
    expect(wholeMetnoDays(blocks('2026-06-04T00:00:00Z', 5, { chance: (i) => (i === 2 ? 70 : 10) }), 0, 'UTC')[0].rainChance).toBe(70);
  });
});

describe('getMetnoDays', () => {
  beforeEach(() => {
    __resetMetnoDays();
    __resetProviderUsage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks once for a place and keeps the answer', async () => {
    const fetch = vi.fn(async () => Response.json({ properties: { timeseries: blocks('2026-06-04T00:00:00Z', 9) } }));
    vi.stubGlobal('fetch', fetch);
    expect((await getMetnoDays(38.72, -9.14, 'UTC')).map((d) => d.date)).toEqual(['2026-06-04', '2026-06-05']);
    await getMetnoDays(38.72, -9.14, 'UTC');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
