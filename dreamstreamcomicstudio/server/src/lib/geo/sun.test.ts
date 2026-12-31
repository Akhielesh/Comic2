import { describe, expect, it } from 'vitest';
import { localStamp, sunDay } from './sun.js';

const clock = (ms: number | undefined, tz: string) => (ms === undefined ? undefined : localStamp(ms, tz)?.slice(11));
const minutes = (hhmm: string | undefined) => (hhmm ? Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)) : NaN);
const near = (got: string | undefined, want: string) => expect(Math.abs(minutes(got) - minutes(want)), `${got} is not near ${want}`).toBeLessThanOrEqual(2);

describe('sunDay', () => {
  // Published times: Greenwich on the two solstices of 2024, Sydney in summer.
  it('agrees with the almanac within two minutes, by the clock of the place', () => {
    const june = sunDay(51.48, 0, '2024-06-21');
    near(clock(june.sunrise, 'Europe/London'), '04:43');
    near(clock(june.sunset, 'Europe/London'), '21:21');
    const december = sunDay(51.48, 0, '2024-12-21');
    near(clock(december.sunrise, 'Europe/London'), '08:04');
    near(clock(december.sunset, 'Europe/London'), '15:53');
    const sydney = sunDay(-33.87, 151.21, '2024-12-21');
    near(clock(sydney.sunrise, 'Australia/Sydney'), '05:41');
    near(clock(sydney.sunset, 'Australia/Sydney'), '20:05');
  });

  it('keeps every moment on the day asked for, also far from Greenwich', () => {
    for (const [lat, lng, tz] of [[35.68, 139.69, 'Asia/Tokyo'], [21.31, -157.86, 'Pacific/Honolulu'], [-36.85, 174.76, 'Pacific/Auckland']] as const) {
      const s = sunDay(lat, lng, '2026-03-20');
      expect(localStamp(s.sunrise!, tz)?.slice(0, 10), tz).toBe('2026-03-20');
      expect(localStamp(s.sunset!, tz)?.slice(0, 10), tz).toBe('2026-03-20');
      expect(s.dawn!).toBeLessThan(s.sunrise!);
      expect(s.goldenFrom!).toBeLessThan(s.sunset!);
      expect(s.dusk!).toBeGreaterThan(s.sunset!);
    }
  });

  it('is the day of the calendar there, also where the date line bends around islands', () => {
    // Samoa and Tonga keep the date of the other side; Kiritimati is 14 hours ahead of Greenwich.
    for (const [lat, lng, tz] of [[-13.83, -171.77, 'Pacific/Apia'], [1.87, -157.4, 'Pacific/Kiritimati'], [-21.14, -175.2, 'Pacific/Tongatapu'], [-43.95, -176.55, 'Pacific/Chatham'], [21.31, -157.86, 'Pacific/Honolulu'], [35.68, 139.69, 'Asia/Tokyo'], [-18.14, 178.44, 'Pacific/Fiji'], [51.88, -176.65, 'America/Adak']] as const) {
      const s = sunDay(lat, lng, '2026-06-21', tz);
      for (const ms of [s.sunrise!, s.noon, s.sunset!]) expect(localStamp(ms, tz)?.slice(0, 10), tz).toBe('2026-06-21');
    }
  });

  it('says so when the sun stays up or down all day', () => {
    expect(sunDay(69.65, 18.96, '2026-06-21')).toMatchObject({ all: 'day', dayMinutes: 1440 });
    const winter = sunDay(69.65, 18.96, '2026-12-21');
    expect(winter).toMatchObject({ all: 'night', dayMinutes: 0 });
    expect(winter.sunrise).toBeUndefined();
    // There is still a blue noon.
    expect(winter.dawn).toBeDefined();
  });
});
