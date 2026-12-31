// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { HOUR_MS } from './frame.js';
import { bestOf, canSee, cloudAt, darkHours, dimmed, faintest, hoursOf, kpNeeded, lightsAt, lightsOf, moonWash, nightCloud, spanOf, starSpots, towardSun, viewOf } from './judge.js';
import { magneticLatitude } from './magnetic.js';
import { nightOf } from './night.js';
import { STARS } from './stars.js';
import type { SkyAurora, SkyCloud, SkyPass, SkyPlace } from './types.js';
import { aheadLine, aheadTitle, answerWords, bodyLine, brightAnswer, capital, cloudLine, darkLine, discWords, enlargeWords, heightWords, hourWords, leadWords, lightsLine, listed, lookWords, moonLine, moonsAt, nightName, passLine, planetsUp, wayName } from './words.js';
import { clock24, momentThere } from './when.js';

const NEW_YORK: SkyPlace = { label: 'New York', lat: 40.7128, lng: -74.006, tz: 'America/New_York' };
const LONDON: SkyPlace = { label: 'London', lat: 51.5074, lng: -0.1278, tz: 'Europe/London' };
const SYDNEY: SkyPlace = { label: 'Sydney', lat: -33.8688, lng: 151.2093, tz: 'Australia/Sydney' };
const TROMSO: SkyPlace = { label: 'Tromsø', lat: 69.6496, lng: 18.956, tz: 'Europe/Oslo' };
const night = nightOf(NEW_YORK, '2026-12-30');
const clock = (ms: number) => clock24(ms, NEW_YORK.tz);
const when = (time: string, day = '2026-12-30') => momentThere(day, time, NEW_YORK.tz);
const body = (id: string) => night.bodies.find((b) => b.id === id)!;
const cloud = (cover: (ms: number) => number): SkyCloud => ({ points: Array.from({ length: 30 }, (_, i): [number, number] => [night.from + i * HOUR_MS, cover(night.from + i * HOUR_MS)]), checkedAt: '2026-12-30T21:00:00Z' });

describe('how much shows', () => {
  it('less with more twilight, more Moon and more city, and never the other way', () => {
    let last = -9;
    for (let sun = 2; sun >= -20; sun--) {
      const now = faintest(sun, -10, 0, 'country');
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
    expect(faintest(-30, 40, 1, 'country')).toBeLessThan(faintest(-30, 40, 0.3, 'country'));
    expect(faintest(-30, -5, 1, 'country')).toBeCloseTo(6.3, 5);
    expect(faintest(-30, -5, 1, 'city')).toBeCloseTo(3.6, 5);
    expect(moonWash(1, -1)).toBe(0);
  });
  it('low things lose light to the air', () => {
    expect(dimmed(90)).toBeCloseTo(0, 2);
    expect(dimmed(10)).toBeGreaterThan(0.9);
    expect(canSee(1, -2, 6)).toBe(false);
    expect(canSee(-4.6, 5, -1)).toBe(true);
  });
  it('the table holds every star once, above and below the horizon', () => {
    const all = starSpots(when('22:00'), NEW_YORK);
    expect(all).toHaveLength(STARS.length);
    const sirius = all[STARS.findIndex((s) => s[4] === 'Sirius')];
    expect(wayName(sirius.az)).toBe('south east');
    expect(sirius.alt).toBeGreaterThan(20);
  });
  it('no two stars share a name, so a tap on one never tells of the other', () => {
    const names = STARS.flatMap((s) => (s[4] ? [s[4]] : []));
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });
});

describe('when each thing is up', () => {
  it('Jupiter from its rise to dawn, Saturn from dusk to its setting', () => {
    const j = viewOf(night, NEW_YORK, body('jupiter'))!;
    expect([j.starts, clock(j.from), j.ends]).toEqual(['rises', '20:23', 'dawn']);
    const s = viewOf(night, NEW_YORK, body('saturn'))!;
    expect([s.starts, s.ends, clock(s.to)]).toEqual(['dusk', 'sets', '23:58']);
  });
  it('a planet in the Sun’s glare is not up, and the words say why', () => {
    expect(viewOf(night, NEW_YORK, body('mercury'))).toBeNull();
    expect(bodyLine(night, NEW_YORK, body('mercury'), when('18:00'), clock)).toBe('Too close to the Sun to be seen tonight.');
  });
  it('says where to look now, when it comes and when it is gone', () => {
    expect(bodyLine(night, NEW_YORK, body('saturn'), when('20:00'), clock)).toBe('In the south west, about halfway up the sky, until it sets at 23:58.');
    expect(bodyLine(night, NEW_YORK, body('jupiter'), when('18:00'), clock)).toBe('Rises in the east at 20:23.');
    expect(bodyLine(night, NEW_YORK, body('saturn'), when('03:00', '2026-12-31'), clock)).toBe('Set at 23:58.');
    expect(bodyLine(night, NEW_YORK, body('venus'), when('05:00', '2026-12-31'), clock)).toMatch(/^Low in the south east, about a fist above the horizon, until dawn, around 0[67]:\d\d\.$/);
  });
  it('nothing is up under a midnight sun', () => {
    const sun = nightOf(TROMSO, '2027-06-21');
    for (const b of sun.bodies) expect(viewOf(sun, TROMSO, b)).toBeNull();
    expect(bestOf(sun, TROMSO, hoursOf(sun, TROMSO))).toBeNull();
    expect(leadWords(sun, TROMSO, null, hoursOf(sun, TROMSO), clock)).toBe('The Sun does not set tonight, so no stars come out.');
    expect(bodyLine(sun, TROMSO, sun.bodies[1], sun.lowest.at, clock)).toMatch(/lost in daylight\.$/);
  });
});

describe('the best hour', () => {
  it('clear sky: after dark, before the Moon, with the most planets', () => {
    const hours = hoursOf(night, NEW_YORK);
    const best = bestOf(night, NEW_YORK, hours)!;
    expect(best.at).toBeGreaterThan(night.darkFrom!);
    expect(best.at + HOUR_MS).toBeLessThan(night.moon.rise! + HOUR_MS);
    expect(best.spoiled).toBeUndefined();
    expect(leadWords(night, NEW_YORK, best, hours, clock)).toBe(`The best hour is ${clock(best.at)} to ${clock(best.at + HOUR_MS)}, with Saturn, Jupiter and Mars up.`);
  });
  it('goes where the cloud opens', () => {
    const hours = hoursOf(night, NEW_YORK, cloud((ms) => (ms > when('02:00', '2026-12-31') && ms < when('05:00', '2026-12-31') ? 5 : 95)));
    const best = bestOf(night, NEW_YORK, hours)!;
    expect(best.at).toBeGreaterThanOrEqual(when('02:00', '2026-12-31'));
    expect(best.at).toBeLessThan(when('05:00', '2026-12-31'));
    expect(cloudLine(hours, clock)).toMatch(/Clearest around 0[2-4]:/);
  });
  it('a night under cloud says so and does not promise anything', () => {
    const hours = hoursOf(night, NEW_YORK, cloud(() => 100));
    const best = bestOf(night, NEW_YORK, hours);
    expect(best?.spoiled).toBe('cloud');
    expect(leadWords(night, NEW_YORK, best, hours, clock)).toMatch(/^Mostly cloudy tonight\./);
    expect(nightCloud(hours)).toBe(100);
  });
  it('no forecast is not a clear sky', () => {
    const hours = hoursOf(night, NEW_YORK);
    expect(nightCloud(hours)).toBeNull();
    expect(cloudLine(hours, clock)).toBe('No cloud forecast for this night.');
    const half: SkyCloud = { points: [[night.from, 10], [night.sunset!, 10]], checkedAt: '' };
    expect(cloudAt(half, when('23:00'))).toBeNull();
    expect(nightCloud(hoursOf(night, NEW_YORK, half))).toBeNull();
    expect(cloudAt({ points: [[0, 20], [6 * HOUR_MS, 80]], checkedAt: '' }, 3 * HOUR_MS)).toBe(50);
    expect(cloudAt({ points: [], checkedAt: '' }, 0)).toBeNull();
  });
  it('a white night still has a darkest hour', () => {
    const n = nightOf(LONDON, '2027-06-21');
    const c = (ms: number) => clock24(ms, LONDON.tz);
    const hours = hoursOf(n, LONDON);
    const best = bestOf(n, LONDON, hours)!;
    expect(Math.abs(best.at + HOUR_MS / 2 - n.lowest.at)).toBeLessThan(1.5 * HOUR_MS);
    expect(darkLine(n, c)).toBe('It never gets fully dark tonight. The sky is darkest around 01:02.');
    expect(darkHours(hours).length).toBeGreaterThan(0);
    const oslo = { label: 'Bodø', lat: 67.28, lng: 14.4, tz: 'Europe/Oslo' };
    expect(darkLine(nightOf(oslo, '2027-07-25'), (ms) => clock24(ms, oslo.tz))).toMatch(/^It stays bright all night\./);
  });
  it('the slider runs from before sunset to after sunrise', () => {
    const [a, b] = spanOf(night);
    expect(a).toBeLessThan(night.sunset!);
    expect(b).toBeGreaterThan(night.sunrise!);
    expect(a % (HOUR_MS / 4)).toBe(0);
  });
  it('what the Moon does', () => {
    expect(moonLine(night, hoursOf(night, NEW_YORK), clock)).toBe('46% lit. It rises at 00:40, so the hours before are the darkest.');
    const dark = nightOf(NEW_YORK, '2027-01-07');
    expect(moonLine(dark, hoursOf(dark, NEW_YORK), clock)).toBe('New Moon, so no moonlight at all.');
    const full = nightOf(NEW_YORK, '2027-01-21');
    expect(moonLine(full, hoursOf(full, NEW_YORK), clock)).toMatch(/up all night, so only the brighter stars show\.$/);
  });
  it('the lit side of the Moon faces the Sun: down and to the right in a northern evening', () => {
    const young = nightOf(NEW_YORK, '2027-01-11');
    const at = young.dusk!;
    const lit = towardSun(young, NEW_YORK, at);
    const moon = viewOf(young, NEW_YORK, young.moon)!.spot;
    expect(moon.alt).toBeGreaterThan(5);
    expect(wayName(lit.az)).toMatch(/west/);
  });
});

describe('northern and southern lights', () => {
  const storm = (kp: number): SkyAurora => ({ points: Array.from({ length: 24 }, (_, i): [number, number] => [night.from - 6 * HOUR_MS + i * 3 * HOUR_MS, i === 5 ? kp : 2]), checkedAt: '' });
  it('the magnetic latitude is the field’s, not the map’s', () => {
    // Values of the model itself (AACGM at 110 km, 2027): the grid between them is off by less than a quarter degree.
    for (const [lat, lng, want] of [[69.65, 18.96, 67.28], [51.5, -0.13, 47.7], [47.6, -122.3, 52.85], [55.95, -3.19, 53.13], [-42.88, 147.33, 53.7], [64.84, -147.7, 65.18]] as const) expect(Math.abs(magneticLatitude(lat, lng)! - want)).toBeLessThan(0.25);
    expect(magneticLatitude(0, 0)).toBeNull();
    expect(magneticLatitude(NaN, 0)).toBeNull();
    expect(magneticLatitude(90, 0)).toBeGreaterThan(80);
    expect(magneticLatitude(60, 179.99)).toBeCloseTo(magneticLatitude(60, -179.99)!, 0);
  });
  it('takes nothing much in Tromsø, a storm in Edinburgh, a big one in New York, and never comes to Quito', () => {
    expect(kpNeeded(69.65, 18.96)).toBe(0);
    expect(kpNeeded(55.95, -3.19)).toBe(5);
    expect(kpNeeded(40.71, -74)).toBe(7);
    expect(kpNeeded(-0.18, -78.47)).toBeNull();
  });
  it('says no, maybe and yes for the reasons it has', () => {
    const no = lightsOf(storm(3), night, NEW_YORK);
    expect(no.verdict).toBe('unlikely');
    expect(lightsLine(no, 40.7, clock)).toBe('Not likely. From here it takes a strong storm (Kp 7 of 9), and the forecast peaks at Kp 3.');
    expect(lightsOf(storm(7.33), night, NEW_YORK).verdict).toBe('chance');
    expect(lightsOf(storm(8), night, NEW_YORK).verdict).toBe('good');
    expect(lightsOf(undefined, night, NEW_YORK).verdict).toBe('no_forecast');
    expect(lightsLine(lightsOf(undefined, night, NEW_YORK), 40.7, clock)).toBe('No forecast for this night. From here it takes a strong storm (Kp 7 of 9).');
    const summer = nightOf(TROMSO, '2027-06-21');
    expect(lightsLine(lightsOf(storm(5), summer, TROMSO), 69, clock)).toBe('The nights are too bright now to see the northern lights.');
    expect(lightsLine({ verdict: 'too_far', need: null }, -10, clock)).toBe('Too far from the pole for the southern lights.');
  });
});

describe('what is that bright thing', () => {
  it('Saturn in the evening south, Venus before dawn, Sirius in the Sydney east', () => {
    expect(brightAnswer(night, NEW_YORK, 225, when('20:00'), clock).words).toBe('At 20:00 that is most likely Saturn, in the south west, about halfway up the sky.');
    expect(brightAnswer(night, NEW_YORK, 135, when('05:30', '2026-12-31'), clock).words).toMatch(/^At 05:30 that is most likely Venus, in the south east.* it is the Moon, in the south/);
    const south = nightOf(SYDNEY, '2026-12-31');
    expect(brightAnswer(south, SYDNEY, 90, momentThere('2026-12-31', '22:00', SYDNEY.tz), (ms) => clock24(ms, SYDNEY.tz)).words).toMatch(/the star Sirius, in the east/);
  });
  it('names the space station only while it passes', () => {
    const at = when('18:30');
    const pass: SkyPass = { path: [{ at, alt: 12, az: 300 }, { at: at + 180_000, alt: 60, az: 220 }, { at: at + 300_000, alt: 20, az: 130 }], top: { at: at + 180_000, alt: 60, az: 220 } };
    expect(brightAnswer(night, NEW_YORK, 225, at + 180_000, clock, [pass]).words).toMatch(/International Space Station.*without blinking/);
    expect(lightsAt(night, NEW_YORK, 225, at + HOUR_MS, [pass]).some((l) => l.kind === 'station')).toBe(false);
    expect(passLine(pass, clock)).toBe('Appears in the north west at 18:30, high up in the south west at 18:33, gone in the south east at 18:35.');
    expect(passLine({ ...pass, fades: true }, clock)).toMatch(/then it fades out in the south east at 18:35\.$/);
  });
  it('says so when there is nothing to name, by night and by day', () => {
    expect(brightAnswer(night, NEW_YORK, 0, when('13:00'), clock).words).toMatch(/too light in New York for stars/);
    const none = brightAnswer(night, NEW_YORK, 330, when('17:20'), clock);
    if (!none.lights.length) expect(none.words).toMatch(/most likely a plane/);
  });
});

describe('words', () => {
  it('directions and heights', () => {
    expect([wayName(0), wayName(359), wayName(224), wayName(-90)]).toEqual(['north', 'north', 'south west', 'west']);
    expect(lookWords({ alt: 9, az: 230 })).toBe('low in the south west, about a fist above the horizon');
    expect(lookWords({ alt: 85, az: 10 })).toBe('almost straight overhead');
    expect(lookWords({ alt: 1, az: 90 })).toBe('right on the horizon in the east');
    expect(lookWords({ alt: -3, az: 90 })).toBe('below the horizon');
    expect(heightWords(20)).toBe('about two fists above the horizon');
  });
  it('lists', () => {
    expect([listed([]), listed(['a']), listed(['a', 'b']), listed(['a', 'b', 'c'])]).toEqual(['', 'a', 'a and b', 'a, b and c']);
    expect(capital('low')).toBe('Low');
  });
  it('dates ahead', () => {
    const at = when('23:13');
    expect(aheadLine({ id: 'x', kind: 'lunar_eclipse', how: 'total', covered: 1, at, from: at - HOUR_MS, to: at + HOUR_MS, alt: 40 }, clock)).toBe("In the Earth's shadow from 22:13 to 00:13, all of it at 23:13.");
    expect(aheadLine({ id: 'x', kind: 'solar_eclipse', how: 'partial', covered: 0.034, at }, clock)).toBe('3% of it is covered at 23:13. Never look without eclipse glasses.');
    expect(aheadTitle({ id: 'x', kind: 'pair', at, pair: ['moon', 'jupiter'] })).toBe('The Moon beside Jupiter');
    expect(aheadLine({ id: 'x', kind: 'shower', at, shower: 'perseids', rate: 60, moonLit: 0.9 }, clock)).toBe('Up to 60 meteors an hour from a really dark place. Moonlight will hide most of them.');
  });
  it('names the night', () => {
    const day = () => '3 Jan';
    expect(['2026-12-30', '2026-12-31', '2026-12-29', '2027-01-03'].map((d) => nightName(d, '2026-12-30', day))).toEqual(['Tonight', 'Tomorrow night', 'Last night', '3 Jan']);
  });
  it('in the middle of a night the best hour is still to come', () => {
    const hours = hoursOf(night, NEW_YORK);
    expect(bestOf(night, NEW_YORK, hours, when('21:00'))!.at).toBe(bestOf(night, NEW_YORK, hours)!.at);
    expect(bestOf(night, NEW_YORK, hours, when('23:50'))!.at).toBeGreaterThanOrEqual(when('23:20'));
    // At dawn there is none left, and none is made up.
    expect(bestOf(night, NEW_YORK, hours, when('07:10', '2026-12-31'))).toBeNull();
  });
  it('the first sentence answers what was asked', () => {
    const hours = hoursOf(night, NEW_YORK);
    const best = bestOf(night, NEW_YORK, hours);
    const at = when('18:00');
    const pass: SkyPass = { path: [{ at: when('19:00'), alt: 10, az: 45 }, { at: when('19:05'), alt: 10, az: 120 }], top: { at: when('19:02'), alt: 40, az: 90 } };
    const base = { place: NEW_YORK, ahead: [{ id: 'e', kind: 'lunar_eclipse' as const, how: 'partial' as const, covered: 0.07, at: Date.parse('2028-01-12T04:13:00Z'), from: Date.parse('2028-01-12T03:45:00Z'), to: Date.parse('2028-01-12T04:41:00Z'), alt: 60 }], checks: [{ source: 'station' as const, state: 'ok' as const }] };
    const day = () => '11 Jan 2028';
    const say = (d: Partial<Parameters<typeof answerWords>[0]>, look?: { az: number; at: number }) => answerWords({ ...base, ...d }, night, hours, best, at, clock, day, look);
    expect(say({})).toBe(leadWords(night, NEW_YORK, best, hours, clock));
    expect(say({ focus: 'saturn' })).toBe('Saturn: in the south, about halfway up the sky, until it sets at 23:58.');
    expect(say({ focus: 'eclipse' })).toBe("Next from New York: partial eclipse of the Moon on 11 Jan 2028. In the Earth's shadow from 22:45 to 23:41, 7% of it at 23:13.");
    expect(say({ focus: 'eclipse', ahead: [] })).toBe('No eclipse can be seen from New York in the next six years.');
    expect(say({ focus: 'station', station: { passes: [pass], orbitAt: '', until: night.to, checkedAt: '' } })).toMatch(/^The space station crosses tonight\. Appears in the north east at 19:00/);
    expect(say({ focus: 'station', station: { passes: [], orbitAt: '', until: night.to, checkedAt: '' } })).toMatch(/does not cross in the dark/);
    expect(say({ focus: 'station', checks: [{ source: 'station', state: 'missed' }] })).toMatch(/could not be read just now/);
    expect(say({ focus: 'aurora', checks: [{ source: 'aurora', state: 'missed' }] })).toBe('The forecast could not be read just now. From here it takes a strong storm (Kp 7 of 9).');
    expect(say({ focus: 'meteors' })).toMatch(/^The Quadrantids are active, with the peak on 11 Jan 2028\. Best looked for from/);
    expect(say({ focus: 'Sirius' }, { az: 225, at: when('20:00') })).toMatch(/^At 20:00 that is most likely Saturn/);
  });
  it('the sky at one hour', () => {
    expect(hourWords({ sun: -30, moon: -4, cloud: 35.4 }, 0.5)).toBe('Really dark, no moonlight, 35% cloud');
    expect(hourWords({ sun: -30, moon: 20, cloud: null }, 0.9)).toBe('Really dark, moonlight');
    expect(hourWords({ sun: -8, moon: 20, cloud: 0 }, 0.1)).toBe('Twilight, the bright stars are out, a thin Moon, 0% cloud');
    expect(hourWords({ sun: 4, moon: 20, cloud: null }, 1)).toBe('Daylight');
  });
  it('what a telescope shows, from the figures of the planet', () => {
    const disc = { size: 20, lit: 1, east: true };
    expect(discWords('saturn', { ...disc, ring: 0.4 }, 0)).toMatch(/^The rings are seen edge on now/);
    expect(discWords('saturn', { ...disc, ring: -8 }, 0)).toMatch(/^The rings are open only a little now\./);
    expect(discWords('saturn', { ...disc, ring: 26 }, 0)).toMatch(/^The rings are wide open now\./);
    expect(discWords('venus', { ...disc, lit: 0.12 }, 0)).toBe('A small telescope shows a thin crescent, like a young Moon.');
    expect(discWords('venus', { ...disc, lit: 0.5 }, 0)).toBe('A small telescope shows a small half Moon.');
    expect(discWords('mercury', { ...disc, lit: 0.97 }, 0)).toBe('A small telescope shows almost a full disc.');
    expect(enlargeWords({ ...disc, size: 45 })).toBe('Enlarged about 40 times the planet looks as wide as the Moon does to the bare eye.');
    const moons = [{ name: 'Io', east: [2, 0, -2] }, { name: 'Europa', east: [5, 6, 7] }];
    expect(moonsAt({ ...disc, moons }, 0.5)).toEqual([{ name: 'Io', east: 1 }, { name: 'Europa', east: 5.5 }]);
    // Before the first hour and after the last one it stays at the end it has.
    expect(moonsAt({ ...disc, moons }, 40)[0].east).toBe(-2);
    expect(moonsAt({ ...disc, moons }, -3)[0].east).toBe(2);
    expect(moonsAt(disc, 3)).toEqual([]);
    expect(discWords('jupiter', { ...disc, moons }, 1)).toContain('Io is in front of it or behind it now.');
  });
  it('no sentence has a dash, an exclamation mark or a hole in it', () => {
    for (const [place, day] of [[NEW_YORK, '2026-12-30'], [LONDON, '2027-06-21'], [SYDNEY, '2027-04-10'], [TROMSO, '2026-12-30'], [TROMSO, '2027-06-21']] as const) {
      const n = nightOf(place, day);
      const hours = hoursOf(n, place);
      const said = [leadWords(n, place, bestOf(n, place, hours), hours, clock), darkLine(n, clock), moonLine(n, hours, clock), cloudLine(hours, clock), ...[n.moon, ...n.bodies].flatMap((b) => hours.filter((_, i) => i % 6 === 0).map((h) => bodyLine(n, place, b, h.at, clock)))];
      for (const s of said) expect(s).toMatch(/^[A-Z0-9][^—–!]*[.]$/);
      for (const s of said) expect(s).not.toMatch(/undefined|NaN|null|\s\s/);
      expect(planetsUp(n, place).length).toBeLessThanOrEqual(5);
    }
  });
});
