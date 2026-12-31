// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { WeatherHourly } from '../../apiTypes.js';
import { bestHours, isPlan, PLAN_IDS, planOf, type PlanHour } from './plans.js';

const LYON = { lat: 45.76, lng: 4.84 };
/** From midnight UTC on 10 June 2026 (02:00 in Lyon). */
const hours = (n: number, make: (i: number) => Partial<WeatherHourly> = () => ({})): PlanHour[] =>
  Array.from({ length: n }, (_, i) => {
    const ms = Date.parse('2026-06-10T00:00:00Z') + i * 3_600_000;
    return { ms, time: new Date(ms + 2 * 3_600_000).toISOString().slice(0, 16), tempC: 16, code: 1, precipProb: 5, rainMm: 0, gustKph: 20, humidity: 55, cloud: 10, uv: 2, ...make(i) };
  });
const clock = (list: PlanHour[], windows: { from: number; to: number }[]) => windows.map((w) => `${list[w.from].time.slice(11, 16)} to ${list[w.to - 1].time.slice(11, 13)}`);

describe('best hours', () => {
  it('leaves out the hours that break a limit', () => {
    const list = hours(24, (i) => ({ precipProb: i >= 8 && i < 12 ? 70 : 5, tempC: i >= 13 && i < 17 ? 26 : 16 }));
    // Too wet from 10:00 to 13:00 and too warm to run from 15:00 to 18:00.
    expect(clock(list, bestHours('run', list, LYON).windows)).toEqual(['06:00 to 09', '14:00 to 14', '19:00 to 21']);
  });

  it('keeps an activity to daylight when it needs it, by the sun and not by a guess', () => {
    const list = hours(24);
    const [w] = bestHours('walk', list, LYON).windows;
    // The sun rises at 05:52 and sets at 21:29 there, so the hour from 21:00 is light up to its middle.
    expect([list[w.from].time.slice(11, 13), list[w.to - 1].time.slice(11, 13)]).toEqual(['06', '21']);
  });

  it('needs hours in a row for washing', () => {
    const list = hours(24, (i) => ({ humidity: i % 3 === 0 ? 85 : 55 }));
    const answer = bestHours('washing', list, LYON);
    expect(answer.windows).toEqual([]);
    expect(answer.nearest).toMatchObject({ fails: expect.any(Array) });
  });

  it('finds low light for photographs and a dark sky for the stars', () => {
    const list = hours(24);
    expect(clock(list, bestHours('photos', list, LYON).windows)).toEqual(['05:00 to 06', '20:00 to 21']);
    // The moon is a thin crescent on 10 June 2026.
    expect(clock(list, bestHours('stars', list, LYON).windows)).toEqual(['02:00 to 03', '23:00 to 01']);
  });

  it('says which figure the forecast does not have, and never passes an hour on it', () => {
    const list = hours(6, () => ({ humidity: undefined }));
    const answer = bestHours('washing', list, LYON);
    expect(answer.unknown.map((l) => l.id)).toEqual(['humidity']);
    const none = bestHours('stars', hours(6), undefined);
    expect(none.unknown.map((l) => l.id)).toEqual(['dark', 'moon']);
  });

  it('names the nearest hour and what is wrong with it when nothing fits', () => {
    const list = hours(24, (i) => ({ gustKph: i === 10 ? 48 : 70, precipProb: i === 10 ? 5 : 90 }));
    const { windows, nearest } = bestHours('cycle', list, LYON);
    expect(windows).toEqual([]);
    expect(list[nearest!.at].time.slice(11, 13)).toBe('12');
    expect(nearest!.fails.map((l) => l.miss)).toEqual(['too windy']);
  });

  it('writes down every limit in the units of the reader', () => {
    const say = { temp: (c: number) => `${c}C`, wind: (k: number) => `${k}k`, hour: (h: number) => `${h}h` };
    for (const id of PLAN_IDS) for (const limit of planOf(id).limits) expect(limit.words(say).length).toBeGreaterThan(4);
    expect(isPlan('run')).toBe(true);
    expect(isPlan('toString')).toBe(false);
  });
});
