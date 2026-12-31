// @vitest-environment node
// The sums against published almanac values. Meeus: Jean Meeus, Astronomical Algorithms (2nd ed.), the worked example
// named. USNO: Astronomical Applications Department, U.S. Naval Observatory, "Phases of the Moon". NASA: Five Millennium
// Canon of Lunar and Solar Eclipses (F. Espenak, J. Meeus). JPL: places computed from the JPL ephemeris DE421.
import { describe, expect, it } from 'vitest';
import { aheadOf, moonEclipse, showersAhead, sunEclipse } from './ahead.js';
import { alongTrack, apart, bodySpot, DAY_MS, HOUR_MS, lifted, siderealAt, spotOf, starsAt, toDate, wrap360 } from './frame.js';
import { discOf, moonsOf, nightNow, nightOf, peakNear, placeOf, type Where } from './night.js';
import { BODY_OF } from './night.js';
import { SHOWERS, showerNamed } from './showers.js';
import { STARS } from './stars.js';
import type { BodyId, SkyNight } from './types.js';
import { clock24, dayThere, isDate, isZone, momentThere, plusDays } from './when.js';

const NEW_YORK: Where = { lat: 40.7128, lng: -74.006, tz: 'America/New_York' };
const LONDON: Where = { lat: 51.5074, lng: -0.1278, tz: 'Europe/London' };
const SYDNEY: Where = { lat: -33.8688, lng: 151.2093, tz: 'Australia/Sydney' };
const TROMSO: Where = { lat: 69.6496, lng: 18.956, tz: 'Europe/Oslo' };
const QUITO: Where = { lat: -0.1807, lng: -78.4678, tz: 'America/Guayaquil' };
const utc = (s: string) => Date.parse(`${s}Z`);
const minutes = (a: number, b: number) => Math.abs(a - b) / 60_000;
const at = (night: SkyNight, id: BodyId) => (id === 'moon' ? night.moon : night.bodies.find((b) => b.id === id)!);

describe('places in the sky, against the almanac', () => {
  it('Meeus 13.b: Venus from the Naval Observatory, 1987 April 10, 19:21 UT', () => {
    const s = spotOf(347.3193375, -6.719892, siderealAt(utc('1987-04-10T19:21:00'), -77.065556), 38.921389);
    expect(s.alt).toBeCloseTo(15.1249, 1);
    expect(s.az).toBeCloseTo(68.0337 + 180, 1);
  });
  it('Meeus 13.b again, with Venus from the library and the light maths over it', () => {
    const p = placeOf(BODY_OF.venus, utc('1987-04-10T19:21:00'));
    expect(p.ra).toBeCloseTo(347.3193, 1);
    expect(p.dec).toBeCloseTo(-6.7199, 1);
    const usno = { lat: 38.921389, lng: -77.065556, tz: 'America/New_York' };
    const s = bodySpot(nightOf(usno, '1987-04-10'), usno, nightOf(usno, '1987-04-10').bodies[1], utc('1987-04-10T19:21:00'));
    expect(Math.abs(s.alt - lifted(15.1249))).toBeLessThan(0.05);
    expect(Math.abs(s.az - 248.0337)).toBeLessThan(0.05);
  });
  it('Meeus 25.b: the Sun on 1992 October 13, 0h TD', () => {
    const p = placeOf(BODY_OF.sun, utc('1992-10-13T00:00:00') - 59_000);
    expect(p.ra).toBeCloseTo(198.378, 2);
    expect(p.dec).toBeCloseTo(-7.7839, 2);
  });
  it('Meeus 47.a and 48.a: the Moon on 1992 April 12, 0h TD, and how much of it is lit', () => {
    const p = placeOf(BODY_OF.moon, utc('1992-04-12T00:00:00') - 59_000);
    expect(p.ra).toBeCloseTo(134.6885, 1);
    expect(p.dec).toBeCloseTo(13.7684, 1);
    expect(p.au * 149_597_870.7).toBeGreaterThan(368_409.7 - 60);
    expect(p.au * 149_597_870.7).toBeLessThan(368_409.7 + 60);
    // Greenwich that evening: the deepest moment is 12 April 0h, the hour of the example.
    expect(nightOf({ lat: 51.48, lng: 0, tz: 'UTC' }, '1992-04-11').moon.lit).toBeCloseTo(0.6786, 2);
  });
  it('Meeus 15.a: Venus rises and sets in Boston on 1988 March 20', () => {
    const boston = { lat: 42.3333, lng: -71.0833, tz: 'America/New_York' };
    const rise = nightOf(boston, '1988-03-19').bodies[1].rise ?? nightOf(boston, '1988-03-20').bodies[1].rise!;
    expect(minutes(rise, utc('1988-03-20T12:25:00'))).toBeLessThan(2);
    expect(minutes(nightOf(boston, '1988-03-19').bodies[1].set!, utc('1988-03-20T02:55:00'))).toBeLessThan(2);
  });

  // Height (before the air lifts it) and azimuth.
  it.each<[string, Where, string, Partial<Record<BodyId, [number, number]>>]>([
    ['New York', NEW_YORK, '2026-12-31T03:00:00', { mars: [5.59, 80.41], jupiter: [17.45, 86.93], saturn: [21.59, 251.64] }],
    ['Sydney', SYDNEY, '2026-12-31T14:00:00', { moon: [1.5, 102.36], mars: [16.55, 64.08], jupiter: [24.3, 52.2] }],
    ['Tromsø', TROMSO, '2026-12-31T05:00:00', { moon: [9.89, 181.88], venus: [1.17, 143.93], mars: [28.03, 214.99], jupiter: [27.43, 230.22] }],
    ['the equator', QUITO, '2027-03-20T08:00:00', { moon: [22.58, 281.0], mars: [15.48, 288.46], jupiter: [10.96, 286.84] }],
    ['London at midsummer', LONDON, '2027-06-21T23:30:00', { moon: [8.03, 139.78], mars: [2.25, 276.44] }]
  ])('JPL DE421, all from one night and straight lines between: %s', (_name, place, when, want) => {
    const ms = utc(when);
    const night = nightOf(place, nightNow(ms, place));
    expect(ms).toBeGreaterThan(night.from);
    expect(ms).toBeLessThan(night.to);
    for (const [id, [alt, az]] of Object.entries(want)) {
      const s = bodySpot(night, place, at(night, id as BodyId), ms);
      expect(Math.abs(s.alt - lifted(alt)), `${id} height`).toBeLessThan(0.05);
      expect(Math.abs(s.az - az), `${id} azimuth`).toBeLessThan(0.05);
    }
  });

  it('stars: Polaris stands as high as the latitude, in the north, all night and carried to the year', () => {
    const [ra, dec] = STARS.find((s) => s[4] === 'Polaris')!;
    for (let h = 0; h < 24; h += 3) {
      const ms = utc('2026-12-31T00:00:00') + h * HOUR_MS;
      const p = toDate(ms)(ra, dec);
      const s = spotOf(p.ra, p.dec, siderealAt(ms, NEW_YORK.lng), NEW_YORK.lat);
      expect(Math.abs(s.alt - NEW_YORK.lat)).toBeLessThan(0.75);
      expect(Math.min(s.az, 360 - s.az)).toBeLessThan(1);
    }
  });
  it('Meeus 21.a: carries Regulus from the year 2000 back to 1978, to 10h 07m 12s and +12 04.5', () => {
    const p = toDate(utc('1978-01-01T00:00:00'))(152.093, 11.967);
    expect(p.ra).toBeCloseTo(151.8, 1);
    expect(p.dec).toBeCloseTo(12.075, 1);
  });
  it('the way back from the horizon to the stars lands on the same place', () => {
    for (const [ra, dec, lat] of [[10, 20, 50], [200, -60, -33], [359, 5, 0.5]] as const) {
      const s = spotOf(ra, dec, 77, lat);
      const back = starsAt(s.alt, s.az, 77, lat);
      expect(back.ra).toBeCloseTo(ra, 6);
      expect(back.dec).toBeCloseTo(dec, 6);
    }
  });
  it('the air lifts the horizon by half a degree and nothing overhead', () => {
    expect(lifted(0)).toBeCloseTo(0.48, 1);
    expect(lifted(90)).toBeCloseTo(90, 2);
    expect(lifted(-30)).toBe(-30);
  });
  it('two planets close together: Jupiter and Saturn on 2020 December 21 were a tenth of a degree apart (NASA)', () => {
    const night = nightOf(NEW_YORK, '2020-12-21');
    const ms = utc('2020-12-21T22:30:00');
    expect(apart(bodySpot(night, NEW_YORK, at(night, 'jupiter'), ms), bodySpot(night, NEW_YORK, at(night, 'saturn'), ms))).toBeCloseTo(0.1, 1);
  });
});

describe('a night', () => {
  it('runs from noon to noon and names its times in order', () => {
    const n = nightOf(NEW_YORK, '2026-12-30');
    expect(n.kind).toBe('dark');
    expect(clock24(n.sunset!, NEW_YORK.tz)).toBe('16:38');
    expect(clock24(n.darkFrom!, NEW_YORK.tz)).toBe('18:16');
    const order = [n.from, n.sunset!, n.dusk!, n.darkFrom!, n.lowest.at, n.darkTo!, n.dawn!, n.sunrise!, n.to];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(n.showers[0].id).toBe('quadrantids');
    expect(n.moon.phase).toBe('last_quarter');
  });
  it('the southern half: sunset and sunrise in Sydney on 21 and 22 December 2025, summer time', () => {
    const n = nightOf(SYDNEY, '2025-12-21');
    expect(minutes(n.sunset!, momentThere('2025-12-21', '20:05', SYDNEY.tz))).toBeLessThan(1.5);
    expect(minutes(n.sunrise!, momentThere('2025-12-22', '05:41', SYDNEY.tz))).toBeLessThan(1.5);
    // The Sun and the planets cross the north there.
    const night = nightOf(SYDNEY, '2026-12-31');
    const s = bodySpot(night, SYDNEY, at(night, 'jupiter'), utc('2026-12-31T17:00:00'));
    expect(Math.min(s.az, 360 - s.az)).toBeLessThan(20);
  });
  it('never gets fully dark in London at midsummer, though the Sun sets', () => {
    const n = nightOf(LONDON, '2027-06-21');
    expect(n.kind).toBe('never_dark');
    expect(n.darkFrom).toBeUndefined();
    expect(n.sunset).toBeDefined();
    expect(n.lowest.alt).toBeGreaterThan(-18);
    expect(n.lowest.alt).toBeLessThan(-14);
    expect(nightOf(LONDON, '2027-05-15').kind).toBe('dark');
    expect(nightOf(LONDON, '2027-07-28').kind).toBe('dark');
  });
  it('midnight sun and polar night in Tromsø', () => {
    const summer = nightOf(TROMSO, '2027-06-21');
    expect(summer.kind).toBe('sun_up');
    expect([summer.sunset, summer.sunrise, summer.dusk, summer.darkFrom]).toEqual([undefined, undefined, undefined, undefined]);
    // It begins about 20 May and ends about 22 July.
    expect(nightOf(TROMSO, '2027-05-12').kind).toBe('never_dark');
    expect(nightOf(TROMSO, '2027-07-30').kind).toBe('never_dark');
    const winter = nightOf(TROMSO, '2026-12-21');
    expect(winter.kind).toBe('sun_down');
    expect(winter.darkFrom! < winter.darkTo!).toBe(true);
    // Noon there is twilight, not night.
    expect(winter.darkFrom! - winter.from).toBeGreaterThan(3 * HOUR_MS);
  });
  it('near the pole in winter the whole day is dark', () => {
    const n = nightOf({ lat: 87, lng: 0, tz: 'UTC' }, '2026-12-21');
    expect(n.kind).toBe('sun_down');
    expect([n.darkFrom, n.darkTo]).toEqual([n.from, n.to]);
  });
  it('at the poles themselves nothing throws', () => {
    for (const lat of [90, -90]) for (const day of ['2027-03-20', '2027-06-21', '2027-12-21']) expect(nightOf({ lat, lng: 0, tz: 'UTC' }, day).to).toBeGreaterThan(0);
  });
  it.each([['Pacific/Kiritimati', 1.87, -157.4], ['Pacific/Pago_Pago', -14.27, -170.7], ['Asia/Kathmandu', 27.7, 85.3], ['Asia/Urumqi', 39.47, 75.99]])('starts in the evening of the day asked for, whatever the zone: %s', (tz, lat, lng) => {
    const place = { lat, lng, tz };
    const n = nightOf(place, '2027-03-20');
    expect(dayThere(n.from, tz)).toBe('2027-03-20');
    expect(dayThere(n.sunset!, tz)).toBe('2027-03-20');
    expect(dayThere(n.sunrise!, tz)).toBe('2027-03-21');
  });
  it('after midnight and before sunrise it is still last evening’s night; by day it is the coming one', () => {
    expect(nightNow(momentThere('2026-12-31', '02:00', NEW_YORK.tz), NEW_YORK)).toBe('2026-12-30');
    expect(nightNow(momentThere('2026-12-31', '07:10', NEW_YORK.tz), NEW_YORK)).toBe('2026-12-30');
    expect(nightNow(momentThere('2026-12-31', '09:00', NEW_YORK.tz), NEW_YORK)).toBe('2026-12-31');
    expect(nightNow(momentThere('2026-12-31', '23:59', NEW_YORK.tz), NEW_YORK)).toBe('2026-12-31');
  });
  it('the clock change falls inside a night without losing an hour of it', () => {
    const n = nightOf(NEW_YORK, '2027-03-13');
    expect((n.to - n.from) / HOUR_MS).toBeCloseTo(24, 1);
    expect(clock24(n.from, NEW_YORK.tz)).toBe('12:05');
    expect(clock24(n.to, NEW_YORK.tz)).toBe('13:05');
  });
  it('a track runs on past 360 instead of jumping back', () => {
    for (const day of ['2027-03-06', '2027-03-07', '2027-03-08', '2027-03-09']) {
      const { ra } = nightOf(LONDON, day).moon.track;
      for (let i = 1; i < ra.length; i++) expect(ra[i] - ra[i - 1]).toBeLessThan(3);
    }
    const track = { step: 6, ra: [359, 361], dec: [0, 1] };
    expect(wrap360(alongTrack(track, 0, 3 * HOUR_MS).ra)).toBeCloseTo(0, 6);
    expect(alongTrack(track, 0, 99 * HOUR_MS).ra).toBe(361);
  });
});

describe('what is coming', () => {
  // USNO, Phases of the Moon 2025, full Moons (UT), and 2027 January 22.
  it.each(['2025-01-13T22:27', '2025-04-13T00:22', '2025-08-09T07:55', '2025-10-07T03:48', '2025-12-04T23:14', '2027-01-22T12:17'])('USNO full Moon %s', (when) => {
    const full = aheadOf(LONDON, utc(`${when}:00`) - 9 * DAY_MS).find((a) => a.kind === 'full_moon')!;
    expect(minutes(full.at, utc(`${when}:00`))).toBeLessThan(1.2);
  });
  it('Meeus 49.a: the new Moon of 1977 February 18 at 3:37:42 TD', () => {
    const made = aheadOf(LONDON, utc('1977-02-10T00:00:00')).find((a) => a.kind === 'new_moon')!;
    expect(minutes(made.at, utc('1977-02-18T03:37:42') - 48_000)).toBeLessThan(1);
  });
  it('NASA: the total eclipse of the Moon on 2025 March 14 at 06:58:44 UT, seen from New York and not from Delhi', () => {
    const seen = moonEclipse(utc('2025-03-01T00:00:00'), NEW_YORK)!;
    expect(minutes(seen.at, utc('2025-03-14T06:58:44'))).toBeLessThan(1);
    expect(seen).toMatchObject({ how: 'total', covered: 1, night: '2025-03-13' });
    const delhi = moonEclipse(utc('2025-03-01T00:00:00'), { lat: 28.6, lng: 77.2, tz: 'Asia/Kolkata' })!;
    // Delhi's next one was 7 September 2025 at 18:11:43 UT.
    expect(minutes(delhi.at, utc('2025-09-07T18:11:43'))).toBeLessThan(1);
  });
  it('NASA: the total eclipse of the Sun on 2024 April 8 from Dallas, totality 18:40:43 to 18:44:35 UT', () => {
    const dallas = sunEclipse(utc('2024-03-01T00:00:00'), { lat: 32.7767, lng: -96.797, tz: 'America/Chicago' })!;
    expect(dallas.how).toBe('total');
    expect(minutes(dallas.at, utc('2024-04-08T18:42:38'))).toBeLessThan(1);
    const newYork = sunEclipse(utc('2024-03-01T00:00:00'), NEW_YORK)!;
    expect(newYork.how).toBe('partial');
    expect(newYork.covered).toBeGreaterThan(0.85);
  });
  // International Meteor Organization, Meteor Shower Calendar: the hour of each peak.
  it.each([['quadrantids', '2025-01-03T15:00'], ['perseids', '2025-08-12T20:00'], ['geminids', '2025-12-14T08:00']])('IMO: the %s peak at %s UT', (id, when) => {
    expect(minutes(peakNear(showerNamed(id)!, utc(`${when}:00`) + 20 * DAY_MS)!, utc(`${when}:00`))).toBeLessThan(100);
  });
  it('a shower is only promised where its source rises, on the night that is dark near the peak', () => {
    const from = utc('2026-12-30T00:00:00');
    expect(showersAhead(from, NEW_YORK)[0]).toMatchObject({ shower: 'quadrantids', night: '2027-01-03' });
    expect(showersAhead(from, SYDNEY).map((s) => s.shower)).not.toContain('quadrantids');
    // The peak falls at noon in New York: the dark hours before it belong to the night of the 5th.
    expect(showersAhead(from, NEW_YORK).find((s) => s.shower === 'eta_aquariids')!.night).toBe('2027-05-05');
    for (const s of showersAhead(from, SYDNEY)) expect(s.rate).toBeLessThanOrEqual(showerNamed(s.shower!)!.zhr);
  });
  it('is sorted, in the future, and never throws at the edges of the map', () => {
    const now = utc('2026-12-31T00:00:00');
    for (const place of [NEW_YORK, SYDNEY, TROMSO, QUITO, { lat: -89.9, lng: 0, tz: 'UTC' }, { lat: 10, lng: 179.99, tz: 'Pacific/Majuro' }]) {
      const list = aheadOf(place, now);
      expect(list.length).toBeGreaterThan(1);
      expect(list.map((a) => a.at)).toEqual(list.map((a) => a.at).sort((a, b) => a - b));
      for (const a of list) expect(a.to ?? a.at + 12 * HOUR_MS).toBeGreaterThan(now);
    }
  });
});

describe('days and clocks', () => {
  it('finds the moment a clock shows a time, also over a clock change', () => {
    expect(momentThere('2026-12-30', '19:40', 'America/New_York')).toBe(utc('2026-12-31T00:40:00'));
    expect(momentThere('2027-03-14', '12:00', 'America/New_York')).toBe(utc('2027-03-14T16:00:00'));
    expect(momentThere('2027-01-01', '00:00', 'Pacific/Kiritimati')).toBe(utc('2026-12-31T10:00:00'));
  });
  it('knows a day and a zone from something else', () => {
    expect([isDate('2027-02-28'), isDate('2027-02-30'), isDate('tomorrow'), isDate(5)]).toEqual([true, false, false, false]);
    expect([isZone('Europe/Oslo'), isZone('Mars/Base')]).toEqual([true, false]);
    expect(plusDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

it('every shower and star in the tables is well formed', () => {
  expect(new Set(SHOWERS.map((s) => s.id)).size).toBe(SHOWERS.length);
  for (const [ra, dec, mag] of STARS) expect(ra >= 0 && ra < 360 && Math.abs(dec) <= 90 && mag > -2 && mag < 6.1).toBe(true);
});

describe('a closer look at a planet', () => {
  // Sidereus Nuncius (Galileo, 1610) draws them night by night: two in the east and one in the west on 7 January (Io and
  // Europa stood too close together to tell apart, and he left out Callisto far away), three in the west on the 8th,
  // only the east on the 10th with one hidden, and on the 13th four for the first time, one of them in the east.
  const drawn = (day: string) => moonsOf(utc(`${day}T17:45:00`));
  it('the moons of Jupiter stand where Galileo drew them', () => {
    const [io, europa, ganymede, callisto] = drawn('1610-01-07');
    expect([io, europa, callisto].every((x) => x > 1)).toBe(true);
    expect(Math.abs(io - europa)).toBeLessThan(1);
    expect(ganymede).toBeLessThan(-1);
    expect(drawn('1610-01-08').slice(0, 3).every((x) => x < -1)).toBe(true);
    const tenth = drawn('1610-01-10');
    expect(Math.abs(tenth[0])).toBeLessThan(1);
    expect(tenth.slice(1).every((x) => x > 1)).toBe(true);
    const four = drawn('1610-01-13');
    expect(four.filter((x) => x < -1)).toHaveLength(3);
    expect(four[1]).toBeGreaterThan(1);
  });
  it('no moon is ever farther out than its own orbit', () => {
    const far = [5.95, 9.55, 15.05, 26.6];
    for (let h = 0; h < 24 * 20; h += 5) moonsOf(utc('2027-02-01T00:00:00') + h * HOUR_MS).forEach((x, i) => expect(Math.abs(x)).toBeLessThan(far[i] + 0.1));
  });
  it('NASA: Mars was 24.3 seconds of arc wide on 2018 July 31 and 25.1 on 2003 August 27; Venus 57.8 in front of the Sun on 2012 June 6', () => {
    expect(discOf('mars', utc('2018-07-31T08:00:00'))!.size).toBeCloseTo(24.3, 1);
    expect(discOf('mars', utc('2003-08-27T09:51:00'))!.size).toBeCloseTo(25.1, 1);
    expect(discOf('venus', utc('2012-06-06T01:29:00'))!.size).toBeCloseTo(57.8, 1);
    expect(discOf('jupiter', utc('2023-11-03T05:00:00'))!.size).toBeCloseTo(49.5, 1);
  });
  it('the rings of Saturn were widest in October 2017, north side to us, and edge on on 2025 March 23', () => {
    expect(discOf('saturn', utc('2017-10-17T00:00:00'))!.ring).toBeCloseTo(27, 0);
    expect(discOf('saturn', utc('2025-03-23T16:00:00'))!.ring).toBeCloseTo(0, 1);
    expect(discOf('saturn', utc('2025-11-24T00:00:00'))!.ring).toBeLessThan(0);
  });
  it('Venus is half lit at its greatest distance from the Sun, in the evening of January 2025 and the morning of June', () => {
    const [evening, morning] = [discOf('venus', utc('2025-01-10T00:00:00'))!, discOf('venus', utc('2025-06-01T00:00:00'))!];
    expect(evening).toMatchObject({ east: true });
    expect(morning).toMatchObject({ east: false });
    expect(Math.abs(evening.lit - 0.5)).toBeLessThan(0.03);
    expect(Math.abs(morning.lit - 0.5)).toBeLessThan(0.03);
  });
  it('a night carries it for the planets the eye finds, the moons for every hour of it', () => {
    const night = nightOf(NEW_YORK, '2026-12-30');
    expect(night.bodies.filter((b) => b.disc).map((b) => b.id)).toEqual(['mercury', 'venus', 'mars', 'jupiter', 'saturn']);
    const moons = night.bodies.find((b) => b.id === 'jupiter')!.disc!.moons!;
    expect(moons.map((m) => m.name)).toEqual(['Io', 'Europa', 'Ganymede', 'Callisto']);
    expect(moons.every((m) => m.east.length >= 24)).toBe(true);
  });
});
