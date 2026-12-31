// @vitest-environment node
// Shapes: Locationforecast 2.0 "complete" (docs.api.met.no/doc/locationforecast/datamodel), Open-Meteo /v1/forecast and
// /v1/air-quality (open-meteo.com/en/docs), Nominatim /search with format=jsonv2.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetGeocode } from './geocode.js';
import { aggregateMetnoDaily } from './metno.js';
import { resolveTools } from './registry.js';
import { __resetWeather, describeWeatherCode, getWeather, getWeatherDetailed, pollenOf, sliceHourly } from './weather.js';

const H = 3_600_000;
const NOW = Date.parse('2026-06-10T22:30:00Z');
const entry = (ms: number, details: Record<string, number>, next: object = { next_1_hours: { summary: { symbol_code: 'rain' }, details: { probability_of_precipitation: 40 } } }) => ({ time: new Date(ms).toISOString().replace('.000', ''), data: { instant: { details }, ...next } });
/** Fifty hours from 22:00 UTC on: 07:00 the next morning in Tokyo. */
const series = (details: (i: number) => Record<string, number>) => Array.from({ length: 50 }, (_, i) => entry(Date.parse('2026-06-10T22:00:00Z') + i * H, details(i)));

let hosts: string[];
let answer: (url: URL) => unknown;
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  hosts = [];
  answer = () => ({ properties: { timeseries: series((i) => ({ air_temperature: 10 + i, wind_speed: 5 })) } });
  __resetProviderUsage();
  __resetGeocode();
  __resetWeather();
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    hosts.push(url.hostname);
    const body = answer(url);
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  }));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('get_weather', () => {
  it('shows hours, days and the sun by the clock of the place', async () => {
    const w = await getWeather('Tokyo, Japan');
    expect(hosts).toEqual(['api.met.no']);
    expect(w).toMatchObject({ location: 'Tokyo, Japan', tz: 'Asia/Tokyo' });
    expect(w.hourly![0]).toMatchObject({ time: '2026-06-11T07:00', tempC: 10 });
    // 07:00 to midnight there is 17 hours: 10 to 26 degrees.
    expect(w.daily[0]).toMatchObject({ date: '2026-06-11', minC: 10, maxC: 26 });
    expect(w.daily[1].date).toBe('2026-06-12');
    expect(w.daily[0].sunrise).toMatch(/^2026-06-11T04:2\d$/);
  });

  it('never asks the free Open-Meteo hosts, which are not for commercial use', async () => {
    answer = () => new Response('down', { status: 500 });
    await expect(getWeather('Tokyo, Japan')).rejects.toBeDefined();
    await expect(getWeather('Some small harbour')).rejects.toThrow(/^The place look-up did not answer/);
    expect(hosts.filter((h) => h.includes('open-meteo'))).toEqual([]);
  });

  it('leaves out a figure the service did not give instead of showing zero', async () => {
    answer = () => ({ properties: { timeseries: series((i) => (i === 0 ? {} : i === 5 ? { wind_speed: 3 } : { air_temperature: 12 })) } });
    const w = await getWeather('Tokyo, Japan');
    expect(w.current.tempC).toBe(12);
    expect(w.current).not.toHaveProperty('windKph');
    expect(w.hourly!.every((h) => h.tempC === 12)).toBe(true);
    __resetWeather();
    answer = () => ({ properties: { timeseries: series(() => ({})) } });
    await expect(getWeather('Tokyo, Japan')).rejects.toThrow(/no temperature/);
  });

  it('shows the last reading with its time while the service is away', async () => {
    await getWeather('Tokyo, Japan');
    vi.setSystemTime(NOW + H);
    answer = () => new Response('down', { status: 500 });
    const { weather } = await getWeatherDetailed('Tokyo, Japan');
    expect(weather.readAt).toBe('2026-06-10T22:30:00.000Z');
    const [tool] = resolveTools(['get_weather']);
    expect((await tool.execute({ location: 'Tokyo, Japan' })).content).toContain('This was read earlier, at 22:30 UTC');
    vi.setSystemTime(NOW + 5 * H);
    await expect(getWeather('Tokyo, Japan')).rejects.toBeDefined();
  });

  it('tells a place that does not exist from a look-up that did not answer', async () => {
    const [tool] = resolveTools(['get_weather']);
    answer = (u) => (u.hostname.startsWith('nominatim') ? [] : {});
    expect(await tool.execute({ location: 'Nowhere at all' })).toMatchObject({ failure: 'empty' });
    answer = () => new Response('down', { status: 500 });
    const out = await tool.execute({ location: 'Some small harbour' });
    expect(out.failure).toBe('provider');
    expect(out.content).toContain('The place look-up did not answer');
  });
});

describe('Open-Meteo answers', () => {
  it('says nothing about pollen where the model has none, and reads the hour it is now', () => {
    expect(pollenOf({ grass_pollen: [null, null], birch_pollen: [null, null] })).toBeUndefined();
    expect(pollenOf({ time: ['2026-06-10T00:00', '2026-06-10T01:00'], grass_pollen: [0, 25], birch_pollen: [null, null] }, '2026-06-10T01:15')).toEqual({ grass: 25, level: 'Moderate' });
    expect(pollenOf({ grass_pollen: [0], birch_pollen: [0] })).toMatchObject({ level: 'None' });
  });

  it('gives an hour the rain that falls in it, which the service writes at its end', () => {
    const time = ['2026-06-11T07:00', '2026-06-11T08:00', '2026-06-11T09:00'];
    const hours = sliceHourly({ time, temperature_2m: [14, 15, 16], weather_code: [3, 61, 3], precipitation: [0, 1.4, 0.2], precipitation_probability: [5, 80, 30], uv_index: [1, null, 3] }, 9 * 3600, NOW);
    expect(hours.map((h) => [h.rainMm, h.precipProb])).toEqual([[1.4, 80], [0.2, 30], [undefined, undefined]]);
    expect(hours[1]).not.toHaveProperty('uv');
  });

  it('starts the hours at the time it is there, not where the server stands', () => {
    // 22:30 UTC is 07:30 in Tokyo.
    const time = Array.from({ length: 48 }, (_, i) => new Date(Date.parse('2026-06-11T00:00:00Z') + i * H).toISOString().slice(0, 16));
    const hours = sliceHourly({ time, temperature_2m: time.map((_, i) => (i === 9 ? null : i)), weather_code: time.map(() => 3) }, 9 * 3600, NOW);
    expect(hours[0].time).toBe('2026-06-11T07:00');
    expect(hours.map((h) => h.tempC)).not.toContain(0);
    expect(hours.some((h) => h.time === '2026-06-11T09:00')).toBe(false);
    // From 07:00 to the end of the second day, without the hour that had no temperature.
    expect(hours).toHaveLength(40);
  });
});

it('a day of the forecast is a day at the place', () => {
  // 02:00 UTC on the 11th is the evening of the 10th in Lima.
  const days = aggregateMetnoDaily([entry(Date.parse('2026-06-11T02:00:00Z'), { air_temperature: 18 }), entry(Date.parse('2026-06-11T15:00:00Z'), { air_temperature: 22 })], describeWeatherCode, -77, 'America/Lima');
  expect(days.map((d) => [d.date, d.maxC])).toEqual([['2026-06-10', 18], ['2026-06-11', 22]]);
});
