// @vitest-environment node
// Shapes: Locationforecast 2.0, MetAlerts 2.0 and Nowcast 2.0 (docs.api.met.no), api.weather.gov /alerts/active (GeoJSON
// with CAP fields), written from their public descriptions. NASA POWER is stood in for: its own file tests it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const past = vi.hoisted(() => ({ answer: null as unknown, asked: 0 }));
vi.mock('../../lib/travel/nasaPower.js', async (original) => ({
  ...(await original<object>()),
  pastWeather: async () => {
    past.asked += 1;
    if (past.answer === 'never') return new Promise(() => undefined);
    return past.answer;
  }
}));

import { __resetProviderUsage, providerForUrl } from '../../lib/providerUsage.js';
import { __resetGeocode } from './geocode.js';
import { resolveTools } from './registry.js';
import { __resetWeather } from './weather.js';
import { weatherCard } from './weatherCard.js';
import { __resetWeatherMore, metAlerts, nowcastOf, nwsWarnings } from './weatherMore.js';

const H = 3_600_000;
const NOW = Date.parse('2026-06-10T12:00:00Z');
const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '');
/** Sixty hours: rain from the seventh hour for eight hours. */
const forecast = () => ({
  geometry: { type: 'Point', coordinates: [10.75, 59.9, 23] },
  properties: {
    meta: { updated_at: '2026-06-10T11:18:40Z' },
    timeseries: Array.from({ length: 60 }, (_, i) => ({
      time: iso(NOW + i * H),
      data: {
        instant: { details: { air_temperature: 16, wind_speed: 4, wind_speed_of_gust: 9, wind_from_direction: 200, relative_humidity: 60, dew_point_temperature: 8, cloud_area_fraction: 40, ultraviolet_index_clear_sky: 3 } },
        next_1_hours: { summary: { symbol_code: i >= 7 && i < 15 ? 'rain' : 'fair_day' }, details: { precipitation_amount: i >= 7 && i < 15 ? 1.5 : 0, probability_of_precipitation: i >= 7 && i < 15 ? 85 : 4, probability_of_thunder: 1 } }
      }
    }))
  }
});
const alert = (more: object = {}, when: string[] = [iso(NOW + 2 * H), iso(NOW + 9 * H)]) => ({
  type: 'Feature',
  when: { interval: when },
  properties: { id: 'a1', event: 'gale', eventAwarenessName: 'Strong wind', area: 'Oslofjorden', severity: 'Moderate', status: 'Actual', description: 'Gusts of 20 m/s are\nexpected.', instruction: 'Secure loose objects.', web: 'https://www.met.no/x', ...more }
});
const spread = (mid: number) => ({ low: mid - 5, mid, high: mid + 5 });
const YEARS = { from: 'power', firstYear: 2006, lastYear: 2025, heightM: 60, weeks: Array.from({ length: 52 }, (_, week) => ({ week, highC: spread(week === 22 ? 20 : 5), lowC: spread(week === 22 ? 10 : -2), wet: 0.34, rainMm: 2 })) };

let asked: string[];
let answers: Record<string, () => unknown>;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  past.answer = YEARS;
  past.asked = 0;
  asked = [];
  answers = { locationforecast: forecast, metalerts: () => ({ features: [alert()] }), nowcast: () => ({}) };
  __resetProviderUsage();
  __resetGeocode();
  __resetWeather();
  __resetWeatherMore();
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    asked.push(input);
    const key = Object.keys(answers).find((k) => input.includes(k));
    const body = key ? answers[key]() : new Response('no', { status: 500 });
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the weather card', () => {
  it('carries two days of hours with every figure the service gave, and when it was made', async () => {
    const { artifact } = await weatherCard('Oslo, Norway', {});
    expect(artifact.hourly).toHaveLength(48);
    expect(artifact.hourly![0]).toMatchObject({ rainMm: 0, precipProb: 4, windKph: 14.4, gustKph: 32.4, windDir: 200, humidity: 60, dewPointC: 8, cloud: 40, uv: 3, thunder: 1 });
    expect(artifact.daily[1]).toMatchObject({ date: '2026-06-11', rainMm: 7.5, gustKph: 32.4 });
    expect(artifact).toMatchObject({ madeAt: '2026-06-10T11:18:40Z', source: { name: 'MET Norway' }, elevationM: 23 });
  });

  it('brings the official warnings of the country and what is usual for the week', async () => {
    const { artifact, content, sources } = await weatherCard('Oslo, Norway', {});
    expect(artifact.warnings).toEqual([
      { id: 'a1', title: 'Strong wind', severity: 'moderate', area: 'Oslofjorden', from: '2026-06-10T14:00:00.000Z', until: '2026-06-10T21:00:00.000Z', text: 'Gusts of 20 m/s are expected.', advice: 'Secure loose objects.', source: { name: 'MET Norway', url: 'https://www.met.no/x' } }
    ]);
    expect(artifact.usual).toMatchObject({ highC: { mid: 20 }, wet: 0.34, years: '2006 to 2025', source: { name: 'NASA POWER' } });
    expect(content).toContain('Official warnings: Strong wind (moderate');
    expect(content).toContain('Dry until about 21:00, then rain through the night.');
    expect(content).toContain('it is about 4°C cooler now');
    expect(sources.map((s) => s.title)).toContain('Past weather: NASA POWER');
  });

  it('says that nobody was asked where no service can be read, and does not ask', async () => {
    const { artifact, content } = await weatherCard('Tokyo, Japan', {});
    expect(artifact).not.toHaveProperty('warnings');
    expect(artifact.warningsFrom).toEqual({ name: 'the World Meteorological Organization', url: 'https://severeweather.wmo.int/', asked: false });
    expect(content).toContain('Official warnings were not checked for this place');
    expect(asked.filter((u) => u.includes('metalerts') || u.includes('nowcast') || u.includes('weather.gov'))).toEqual([]);
  });

  it('never turns a service that did not answer into "no warnings"', async () => {
    answers.metalerts = () => new Response('down', { status: 503 });
    const { artifact, content } = await weatherCard('Oslo, Norway', {});
    expect(artifact).not.toHaveProperty('warnings');
    expect(artifact.warningsFrom).toMatchObject({ asked: true });
    expect(content).toContain('Official warnings could not be read just now.');
  });

  it('does not wait for the past years longer than a few seconds', async () => {
    past.answer = 'never';
    const started = performance.now();
    const { artifact } = await weatherCard('Oslo, Norway', {});
    expect(artifact).not.toHaveProperty('usual');
    expect(performance.now() - started).toBeLessThan(6_000);
  });

  it('puts several places on one card, and names the one it could not find', async () => {
    const [tool] = resolveTools(['get_weather']);
    const out = await tool.execute({ location: 'Oslo, Norway', also: ['Tokyo, Japan', 'Oslo, Norway', 'Lima, Peru', 'Some small harbour'] });
    const card = out.artifacts![0].data as { others: { location: string; hourly: unknown[] }[] };
    expect(card.others.map((o) => o.location)).toEqual(['Tokyo, Japan', 'Lima, Peru']);
    expect(out.content).toContain('No forecast was found for Some small harbour: say so.');
  });

  it('opens on the day that was asked for, and says so when the forecast does not reach it', async () => {
    const near = await weatherCard('Oslo, Norway', { day: '2026-06-11' });
    expect(near.artifact.focus).toBe('2026-06-11');
    expect(near.content).toContain('The day they asked about: Rain is likely on Thursday 11 June (85%, about 7.5 mm)');
    const far = await weatherCard('Oslo, Norway', { day: '2026-12-24' });
    expect(far.content).toContain('Thursday 24 December is past the forecast');
    expect(far.artifact.usual!.highC.mid).toBe(5);
    expect((await weatherCard('Oslo, Norway', { day: '2026-06-01' })).artifact).not.toHaveProperty('focus');
  });

  it('finds the hours for what they want to do, with the limits it used', async () => {
    const { artifact, content } = await weatherCard('Oslo, Norway', { plan: 'run' });
    expect(artifact.plan).toBe('run');
    expect(content).toContain('Good hours for a run: 14:00 on 2026-06-10 for 7 h');
    expect(content).toContain('Limits used: chance of rain 30% or less, feels like 2°C (36°F) to 20°C (68°F), gusts up to 40 km/h');
    expect((await weatherCard('Oslo, Norway', { plan: 'surfing' })).artifact).not.toHaveProperty('plan');
  });
});

describe('answers of the services', () => {
  it('counts the US service in its own budget', () => {
    expect(providerForUrl('https://api.weather.gov/alerts/active?point=1,2')).toBe('nws');
  });

  it('keeps real US alerts that still hold, the heaviest first', () => {
    const p = (more: object) => ({ properties: { id: 'x', status: 'Actual', messageType: 'Alert', event: 'Heat Advisory', severity: 'Moderate', areaDesc: 'Travis, TX', onset: '2026-06-10T18:00:00-05:00', ends: '2026-06-11T20:00:00-05:00', senderName: 'NWS Austin/San Antonio TX', description: 'WHAT: heat\nindex of 108.\n\nWHERE: here.', instruction: null, ...more } });
    const list = nwsWarnings({ features: [p({}), p({ event: 'Tornado Warning', severity: 'Extreme' }), p({ status: 'Test' }), p({ messageType: 'Cancel' }), p({ ends: '2026-06-10T01:00:00Z' }), p({ severity: 'Unknown', event: 'Special Weather Statement', ends: null, expires: '2026-06-10T22:00:00Z' })] }, 'https://forecast.weather.gov/x', NOW);
    expect(list.map((w) => [w.title, w.severity])).toEqual([['Tornado Warning', 'extreme'], ['Heat Advisory', 'moderate'], ['Special Weather Statement', 'minor']]);
    expect(list[1]).toMatchObject({ text: 'WHAT: heat index of 108.\n\nWHERE: here.', from: '2026-06-10T23:00:00.000Z', source: { name: 'NWS Austin/San Antonio TX', url: 'https://forecast.weather.gov/x' } });
    expect(list[1]).not.toHaveProperty('advice');
    expect(() => nwsWarnings({ title: 'Not found' }, 'https://x.example')).toThrow();
  });

  it('keeps a link of a warning only when it is the service itself', () => {
    expect(metAlerts({ features: [alert({ web: 'https://met.no.example/x' })] }, NOW)[0].source.url).toBe('https://www.met.no/en');
    expect(metAlerts({ features: [alert({}, [iso(NOW - 9 * H), iso(NOW - H)])] }, NOW)).toEqual([]);
  });

  it('reads the radar only where it sees', () => {
    const steps = (coverage: string) => ({ properties: { meta: { radar_coverage: coverage }, timeseries: Array.from({ length: 20 }, (_, i) => ({ time: iso(NOW + (i - 2) * 300_000), data: { instant: { details: { precipitation_rate: i > 8 ? 2.4 : 0 } } } })) } });
    expect(nowcastOf(steps('ok'), NOW)!.steps[0]).toEqual({ time: '2026-06-10T12:00:00.000Z', mmPerHour: 0 });
    expect(nowcastOf(steps('no coverage'), NOW)).toBeNull();
    expect(nowcastOf({}, NOW)).toBeNull();
  });
});
