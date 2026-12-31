// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { WeatherHourly } from '../../apiTypes.js';
import { againstUsual, decide, decideDay, dewWords, feelsOf, hoursOver, uvWords, wetSpells, wetness, type Say } from './reading.js';
import { formatClock, formatRain, formatTemp, formatWind, fromWords, unitsOf } from './units.js';
import { momentOf, offsetAt, stampAt } from './time.js';

const say: Say = { temp: (c) => formatTemp(c, 'C'), wind: (k) => formatWind(k, 'km/h'), rain: (m) => formatRain(m, 'mm'), hour: (h) => formatClock(h, 0, true) };
/** `n` hours from `start` o'clock on 30 December, each as `make` says. */
const hours = (start: number, n: number, make: (i: number, hour: number) => Partial<WeatherHourly> = () => ({})): WeatherHourly[] =>
  Array.from({ length: n }, (_, i) => {
    const at = new Date(Date.parse('2026-12-30T00:00:00Z') + (start + i) * 3_600_000).toISOString();
    const hour = Number(at.slice(11, 13));
    return { time: at.slice(0, 16), tempC: 18, code: 2, precipProb: 5, rainMm: 0, isDay: hour >= 7 && hour < 19, ...make(i, hour) };
  });
const rain = { code: 63, precipProb: 80, rainMm: 1.2 };
const lead = (list: WeatherHourly[]) => decide(list, say)!.lead;
const advice = (list: WeatherHourly[]) => decide(list, say)!.advice;

describe('the sentence that decides something', () => {
  it('says when the rain comes and that it lasts the night', () => {
    const list = hours(14, 24, (i, h) => ({ tempC: h >= 18 || h < 7 ? 11 : 19, ...(i >= 5 && i < 16 ? rain : {}) }));
    expect(decide(list, say)).toEqual({ lead: 'Dry until about 7 pm, then rain through the night.', advice: 'Take an umbrella and a jacket for the evening.' });
  });

  it('says when it stops, and when it comes back', () => {
    expect(lead(hours(9, 24, (i) => (i < 5 ? rain : {})))).toBe('Rain until about 2 pm, then dry.');
    expect(lead(hours(9, 24, (i) => (i < 5 || (i >= 12 && i < 15) ? rain : {})))).toBe('Rain until about 2 pm, and again from about 9 pm.');
    expect(lead(hours(9, 24, (i) => (i < 2 ? rain : i >= 8 && i < 10 ? { ...rain, code: 95 } : {})))).toBe('Rain until about 11 am, and rain and thunder from about 5 pm.');
  });

  it('does not promise more than the hours it has', () => {
    expect(lead(hours(9, 12))).toBe('Dry until at least this evening.');
    expect(lead(hours(15, 24))).toBe('Dry until at least tomorrow afternoon.');
    expect(lead(hours(15, 10))).toBe('Dry until at least after midnight.');
    expect(advice(hours(15, 24))).toBe('You do not need an umbrella.');
  });

  it('calls a chance under a half a chance', () => {
    expect(lead(hours(10, 24, (i) => (i >= 6 && i < 9 ? { precipProb: 40, code: 80 } : {})))).toBe('Probably dry. There is a 40% chance of light showers between about 4 pm and 7 pm.');
  });

  it('reads hours without a chance by their amount, and without either by their sky', () => {
    expect(wetness({ code: 61, rainMm: 0.4 })).toBe(2);
    expect(wetness({ code: 61, rainMm: 0 })).toBe(0);
    expect(wetness({ code: 61 })).toBe(2);
    expect(wetness({ code: 3 })).toBe(0);
    expect(wetness({ code: 61, precipProb: 60, rainMm: 0 })).toBe(1);
  });

  it('puts one dry hour inside a wet stretch and names what falls most', () => {
    const { spells, sure } = wetSpells(hours(0, 8, (i) => ([1, 2, 4].includes(i) ? { ...rain, code: i === 4 ? 61 : 63 } : {})));
    expect(sure).toBe(true);
    expect(spells).toMatchObject([{ from: 1, to: 5, what: 'rain', chance: 80 }]);
    expect(spells[0].mm).toBeCloseTo(3.6);
  });

  it('warns about the thing that matters most: a storm, thunder, heat, ice, strong sun', () => {
    expect(advice(hours(9, 24, (i) => ({ gustKph: i === 6 ? 88 : 30 })))).toBe('Gusts reach 88 km/h around 3 pm: tie things down and keep away from trees.');
    expect(advice(hours(9, 24, (i) => (i === 7 ? { ...rain, code: 95 } : {})))).toBe('Thunder is possible from about 4 pm: plan to be inside by then.');
    expect(advice(hours(9, 24, (_, h) => ({ tempC: h === 15 ? 34 : 26 })))).toBe('Hot, up to 34° at about 3 pm: keep to the shade then.');
    expect(advice(hours(16, 24, (i) => (i < 4 ? { ...rain, tempC: 3 } : { tempC: -2 })))).toBe('It drops below freezing after the rain: watch for ice.');
    expect(advice(hours(8, 24, (_, h) => ({ uv: h >= 11 && h < 15 ? 8 : 1 })))).toBe('Strong sun from 11 am to 3 pm: cover up or stay in the shade.');
    expect(advice(hours(12, 24, (i) => (i >= 1 && i < 5 ? { ...rain, gustKph: 60 } : {})))).toMatch(/^Take a rain jacket, it is too windy for an umbrella/);
  });

  it('says nothing when there are no hours, or hours nobody can read', () => {
    expect(decide([], say)).toBeNull();
    expect(decide([{ time: 'soon', tempC: 1, code: 1 }], say)).toBeNull();
  });
});

describe('one day in a sentence', () => {
  const day = { date: '2027-01-02', minC: 4, maxC: 11, code: 2, description: 'Partly cloudy' };
  const name = () => 'Saturday';
  it('says how sure the rain is, with its amount', () => {
    expect(decideDay({ ...day, code: 63, precipProb: 70, rainMm: 8.2 }, say, name)).toEqual({ lead: 'Rain is likely on Saturday (70%, about 8.2 mm), 4° to 11°.', advice: 'Take an umbrella.' });
    expect(decideDay({ ...day, code: 81, precipProb: 60 }, say, () => 'tomorrow').lead).toBe('Showers are likely tomorrow (60%), 4° to 11°.');
    expect(decideDay({ ...day, precipProb: 40 }, say, name).lead).toBe('Probably dry on Saturday, with a 40% chance of rain, 4° to 11°.');
    expect(decideDay({ ...day, precipProb: 10, gustKph: 62 }, say, name)).toEqual({ lead: 'Dry and partly cloudy on Saturday, 4° to 11°.', advice: 'Gusts reach 62 km/h.' });
  });
});

describe('how warm it feels', () => {
  it('is the wind chill in the cold and the heat index in the heat, by the published tables', () => {
    // NWS tables: 0 °F with 15 mph is -19 °F; 90 °F with 70% is 105 or 106 °F.
    expect(feelsOf({ tempC: -17.78, windKph: 24.14 }) * 1.8 + 32).toBeCloseTo(-19, 0);
    expect(Math.abs(feelsOf({ tempC: 32.22, humidity: 70 }) * 1.8 + 32 - 105.9)).toBeLessThan(0.6);
  });
  it('adds nothing in between, and keeps the figure of a service that has one', () => {
    expect(feelsOf({ tempC: 18, windKph: 30, humidity: 80 })).toBe(18);
    expect(feelsOf({ tempC: 5 })).toBe(5);
    expect(feelsOf({ tempC: 5, windKph: 30, feelsLikeC: 1 })).toBe(1);
  });
});

describe('words for figures', () => {
  it('finds the hours around the strongest one', () => {
    expect(hoursOver([1, 6, 7, 5, 6], 6)).toEqual([1, 3]);
    expect(hoursOver([undefined, 2], 6)).toBeNull();
  });
  it('compares with other years only as far as the figures go', () => {
    const usual = { highC: { low: 14, mid: 18, high: 23 }, lowC: { low: 5, mid: 8, high: 12 }, wet: 0.3, years: '2006 to 2025', source: { name: 'x', url: 'https://x.example' } };
    expect(againstUsual(18.9, usual)).toMatchObject({ way: 'same', inside: true });
    expect(againstUsual(25, usual)).toMatchObject({ way: 'warmer', inside: false, gap: 7 });
  });
  it('names the UV index and the damp', () => {
    expect([1, 4, 6, 9, 11].map(uvWords)).toEqual(['low', 'moderate', 'high', 'very high', 'extreme']);
    expect(dewWords(22, 28)).toBe('very muggy');
    expect(dewWords(8, 24)).toBe('dry and pleasant');
    expect(dewWords(4, 5)).toBe('damp');
  });
});

describe('units follow the person', () => {
  it('by the region of their language', () => {
    expect(unitsOf('en-US')).toEqual({ temp: 'F', wind: 'mph', rain: 'in', hour12: true });
    expect(unitsOf('en-GB')).toEqual({ temp: 'C', wind: 'mph', rain: 'mm', hour12: false });
    expect(unitsOf('nb-NO')).toMatchObject({ temp: 'C', wind: 'm/s' });
    expect(unitsOf('de')).toMatchObject({ temp: 'C', wind: 'km/h', rain: 'mm', hour12: false });
    expect(unitsOf('not a language')).toMatchObject({ temp: 'C', hour12: false });
  });
  it('writes small amounts as small, never as nothing', () => {
    expect(formatRain(0.04, 'mm')).toBe('under 0.1 mm');
    expect(formatRain(0, 'mm')).toBe('0 mm');
    expect(formatRain(12.6, 'mm')).toBe('13 mm');
    expect(formatRain(1.3, 'in')).toBe('0.05 in');
    expect(formatTemp(-0.2, 'C')).toBe('0°');
    expect(fromWords(225)).toBe('south-west');
  });
});

describe('the clock of a place', () => {
  it('goes to a moment and back, through a clock change', () => {
    const ms = momentOf('2026-06-11T07:00', 'Asia/Tokyo')!;
    expect(new Date(ms).toISOString()).toBe('2026-06-10T22:00:00.000Z');
    expect(stampAt(ms, 'Asia/Tokyo')).toBe('2026-06-11T07:00');
    // Paris moves its clocks on 29 March 2026 at 01:00 UTC.
    expect(offsetAt(momentOf('2026-03-29T04:00', 'Europe/Paris')!, 'Europe/Paris')).toBe(120);
    expect(offsetAt(momentOf('2026-03-29T01:00', 'Europe/Paris')!, 'Europe/Paris')).toBe(60);
  });
  it('uses the sun where the zone is unknown, and says so little when it knows nothing', () => {
    expect(new Date(momentOf('2026-06-11T07:00', undefined, 139.7)!).toISOString()).toBe('2026-06-10T22:00:00.000Z');
    expect(momentOf('2026-06-11T07:00', undefined)).toBeNull();
    expect(momentOf('soon', 'Asia/Tokyo')).toBeNull();
    expect(stampAt(0, 'Not/AZone')).toBeNull();
  });
});
