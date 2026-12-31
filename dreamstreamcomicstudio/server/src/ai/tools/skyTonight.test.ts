// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SkyTonightArtifact } from '../../../../apiTypes.js';
import { nightOf } from '../../../../shared/sky/night.js';
import { __resetProviderRest } from '../../lib/providerRest.js';
import { __resetProviderUsage, providerForUrl } from '../../lib/providerUsage.js';
import { __resetMetnoCloud } from './metno.js';
import { cloudSeries, kpRows, lightsMap, ORBIT_ROW } from './skySources.fixtures.js';
import { __resetSkySources, lightsOver, passesOf, readKp, readLights, readOrbit } from './skySources.js';
import { __resetSky, makeSkyTool, WAYS } from './skyTonight.js';
import { toolDeadlineMs } from './toolDeadline.js';
import type { ToolContext } from './types.js';

const NEW_YORK = { lat: 40.7128, lng: -74.006, tz: 'America/New_York' };
const NOW = Date.parse('2026-12-30T22:30:00Z');
const night = nightOf(NEW_YORK, '2026-12-30');
type Answers = { cloud?: unknown; kp?: unknown; lights?: unknown; orbit?: unknown };
const asked: string[] = [];
/** Each source answers with what it is given; one without an answer is down. */
const world = (a: Answers) =>
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input);
    asked.push(url);
    const body = /api\.met\.no/.test(url) ? a.cloud : /k-index-forecast/.test(url) ? a.kp : /ovation/.test(url) ? a.lights : /celestrak/.test(url) ? a.orbit : undefined;
    if (body === undefined) return new Response('down', { status: 503 });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
const full: Answers = { cloud: cloudSeries(NOW - 3_600_000, () => 12), kp: kpRows(night, [2.33, 3, 2.67, 3.33, 2, 1.67, 2, 2]), orbit: [ORBIT_ROW], lights: lightsMap(40) };
const here: ToolContext = { timezone: 'America/New_York', location: { city: 'New York', country: 'US', lat: 40.7128, lng: -74.006 } };
const run = async (args: Record<string, unknown>, ctx: ToolContext | undefined = here) => {
  const out = await makeSkyTool(ctx).execute(args);
  return { out, data: out.artifacts?.[0]?.data as SkyTonightArtifact | undefined };
};
const state = (d: SkyTonightArtifact | undefined, source: string) => d?.checks.find((c) => c.source === source)?.state;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  asked.length = 0;
  __resetSky();
  __resetSkySources();
  __resetMetnoCloud();
  __resetProviderRest();
  __resetProviderUsage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('what the sources send', () => {
  it('the storm scale, as records and as the older lists', () => {
    const rows = [{ time_tag: '2026-12-30T00:00:00', kp: 2.67, observed: 'observed', noaa_scale: null }, { time_tag: '2026-12-30T03:00:00', kp: '5.33', observed: 'predicted', noaa_scale: 'G1' }];
    const want = [[Date.parse('2026-12-30T00:00:00Z'), 2.67], [Date.parse('2026-12-30T03:00:00Z'), 5.33]];
    expect(readKp(rows)).toEqual(want);
    expect(readKp([['time_tag', 'kp', 'observed', 'noaa_scale'], ['2026-12-30 00:00:00', '2.67', 'observed', null], ['2026-12-30 03:00:00', '5.33', 'predicted', 'G1']])).toEqual(want);
  });
  it.each([[null], [[]], [{ error: 'x' }], [[{ time_tag: 'soon', kp: 3 }]], [[{ time_tag: '2026-12-30T00:00:00', kp: 47 }]], [[['a', 'b'], [1, 2]]], ['<html>']])('something else than the storm scale is not an answer: %j', (raw) => expect(readKp(raw)).toBeNull());
  it('the map of the lights, by whole degrees and round the back of the world', () => {
    const map = readLights(lightsMap(40))!;
    expect(map.at).toBe(Date.parse('2026-12-30T22:15:00Z'));
    expect([lightsOver(map, 69.6, 18.9), lightsOver(map, 69.6, -0.4), lightsOver(map, 40.7, -74), lightsOver(map, 70, 180)]).toEqual([40, 40, 0, 40]);
  });
  it('a small part of the map is not a map without lights', () => {
    expect(readLights({ 'Forecast Time': '2026-12-30T22:15:00Z', coordinates: [[0, 70, 5]] })).toBeNull();
    expect(readLights({ coordinates: [] })).toBeNull();
    expect(readLights([])).toBeNull();
  });
  it('the orbit needs every figure and has to be the station’s', () => {
    expect(readOrbit([ORBIT_ROW])?.at).toBe(Date.parse('2026-12-30T12:00:00Z'));
    expect(readOrbit([{ ...ORBIT_ROW, NORAD_CAT_ID: 48274 }])).toBeNull();
    expect(readOrbit([{ ...ORBIT_ROW, MEAN_ANOMALY: undefined }])).toBeNull();
    expect(readOrbit([{ ...ORBIT_ROW, MEAN_MOTION: 1.0027 }])).toBeNull();
    expect(readOrbit('No GP data found')).toBeNull();
  });
  it('crossings agree with a second program on the same orbit (Skyfield 1.55, JPL DE421)', () => {
    const { orbit, at } = readOrbit([ORBIT_ROW])!;
    const passes = passesOf(orbit, NEW_YORK, at, at + 4 * 86_400_000);
    // Top of the crossing: time, height and azimuth, for the ones that are lit under a dark sky.
    for (const [when, alt, az] of [['2026-12-31T11:46:05Z', 44.6, 222.0], ['2027-01-01T10:58:08Z', 81.2, 218.0], ['2027-01-03T10:58:39Z', 26.5, 225.6]] as const) {
      const p = passes.find((x) => Math.abs(x.top.at - Date.parse(when)) < 11_000);
      expect(p, when).toBeDefined();
      expect(Math.abs(p!.top.alt - alt)).toBeLessThan(0.6);
      if (alt < 60) expect(Math.abs(p!.top.az - az)).toBeLessThan(6);
    }
    // At midnight the station is in the Earth's shadow: it crosses, and nobody sees it.
    expect(passes.some((x) => Math.abs(x.top.at - Date.parse('2026-12-31T05:16:30Z')) < 300_000)).toBe(false);
    for (const p of passes) expect(p.path.length).toBeLessThanOrEqual(16);
  });
  it('each source has a name and a budget of its own', () => {
    expect([providerForUrl('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json'), providerForUrl('https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=JSON')]).toEqual(['noaa-swpc', 'celestrak']);
  });
});

describe('sky_tonight', () => {
  it('answers for the place the person is in, with everything answered', async () => {
    world(full);
    const { out, data } = await run({});
    expect(data!.place).toMatchObject({ label: 'New York', tz: 'America/New_York' });
    expect(data!.night.date).toBe('2026-12-30');
    expect(data!.checks.map((c) => `${c.source} ${c.state}`)).toEqual(['cloud ok', 'aurora ok', 'station ok']);
    expect(out.content).toMatch(/Saturn: seen 1[67]:\d\d to 23:58/);
    expect(out.content).toMatch(/Cloud: Clear all night, about 12% of the sky covered\./);
    expect(out.content).toMatch(/Not likely\. From here it takes a strong storm \(Kp 7 of 9\)/);
    expect(out.content).toMatch(/Quadrantids/);
    expect(out.notice).toBeUndefined();
    expect(out.citations?.map((c) => c.url)).toHaveLength(3);
    expect(JSON.stringify(data).length).toBeLessThan(16_000);
  });
  it('asks each source once and sends it nothing but the place', async () => {
    world(full);
    await run({});
    await run({ date: '2026-12-31' });
    expect(asked).toHaveLength(3);
    expect(asked.filter((u) => /celestrak|swpc/.test(u)).join()).not.toMatch(/40\.7|74\.0|York/);
  });
  it('what is that bright thing: one answer, worked out here', async () => {
    world(full);
    const { out, data } = await run({ looking: 'south west', at: '20:00' });
    expect(out.content.split('\n')[0]).toBe('ANSWER to what the light is: At 20:00 that is most likely Saturn, in the south west, about halfway up the sky.');
    expect(data).toMatchObject({ look: { az: 225 }, focus: 'saturn' });
    const early = await run({ looking: 'south-east', at: '5:30' });
    expect(early.out.content).toMatch(/^ANSWER.*At 05:30 that is most likely Venus/);
  });
  it('nobody answers: the sky is still there, and each silence is named', async () => {
    world({});
    const { out, data } = await run({});
    expect(data!.checks.map((c) => c.state)).toEqual(['missed', 'missed', 'missed']);
    expect(data!.cloud ?? data!.aurora ?? data!.station).toBeUndefined();
    expect(out.content).toMatch(/Did not answer: MET Norway.*NOAA.*CelesTrak/);
    expect(out.content).toMatch(/Cloud: the forecast could not be read just now/);
    expect(out.content).not.toMatch(/Clear all night|no crossing/);
    expect(out.notice?.message).toMatch(/holds\.$/);
    expect(out.failure).toBeUndefined();
  });
  it.each<[string, Answers, string]>([['an empty list', { ...full, kp: [] }, 'aurora'], ['a page instead of data', { ...full, orbit: '<html>busy</html>' }, 'station'], ['a forecast without cloud', { ...full, cloud: { properties: { timeseries: [{ time: '2026-12-30T22:00:00Z', data: {} }] } } }, 'cloud']])('%s counts as no answer, and the others stay', async (_n, a, source) => {
    world(a);
    const { data } = await run({});
    expect(data!.checks.filter((c) => c.state === 'missed').map((c) => c.source)).toEqual([source]);
  });
  it('a night too far ahead asks nobody and says why', async () => {
    world(full);
    const { out, data } = await run({ date: '2027-06-21' });
    expect(asked).toHaveLength(0);
    expect(data!.checks.every((c) => c.state === 'off' && c.why)).toBe(true);
    expect(out.notice).toBeUndefined();
    expect(out.content).toMatch(/no forecast for this night/);
  });
  it('the station can be turned off, and near the equator nobody asks about northern lights', async () => {
    world(full);
    vi.stubEnv('SKY_STATION', 'off');
    const { data } = await run({}, { location: { city: 'Quito', country: 'EC', lat: -0.18, lng: -78.47 } });
    expect([state(data, 'station'), state(data, 'aurora')]).toEqual(['off', 'off']);
    expect(asked.some((u) => /celestrak|swpc/.test(u))).toBe(false);
  });
  it('the big map of the lights is read only where they stand and while it is dark', async () => {
    world({ ...full, lights: lightsMap(40, '2026-12-30T22:30:00Z') });
    const tromso = { location: { city: 'Tromsø', country: 'NO', lat: 69.65, lng: 18.96 } };
    const { data, out } = await run({}, tromso);
    expect(data!.aurora!.now?.chance).toBe(40);
    expect(out.content).toMatch(/gives 40% overhead/);
    expect(data!.night.kind).toBe('sun_down');
  });
  it('bad words are said, not guessed at', async () => {
    world(full);
    expect((await run({ date: 'tomorrow' })).out.failure).toBe('input');
    expect((await run({ date: '1066-10-14' })).out.failure).toBe('input');
    expect((await run({}, {})).out).toMatchObject({ failure: 'input', content: expect.stringMatching(/Ask which city/) });
    const odd = await run({ looking: 'up', at: '25:99', focus: 'ufo' });
    expect(odd.data!.look).toBeUndefined();
    expect(odd.data!.focus).toBeUndefined();
  });
  it('a place by its coordinates, and a time after midnight in the same night', async () => {
    world(full);
    const { data } = await run({ place: '-33.8688, 151.2093', date: '2026-12-31', looking: 'east', at: '01:00' });
    expect(data!.place.tz).toBe('Australia/Sydney');
    expect(new Date(data!.look!.at).toISOString()).toBe('2026-12-31T14:00:00.000Z');
  });
  it('a stop by the person ends it', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    const stop = new AbortController();
    const work = makeSkyTool(here).execute({}, stop.signal);
    stop.abort(new Error('stopped'));
    await expect(work).rejects.toThrow();
  });
  it('is described with its limits, and has the longer deadline', () => {
    const t = makeSkyTool();
    expect(t.description).toMatch(/Do NOT use it for/);
    expect((t.parameters as { properties: { looking: { enum: string[] } } }).properties.looking.enum).toEqual(Object.keys(WAYS));
    expect(toolDeadlineMs('sky_tonight')).toBe(toolDeadlineMs('check_recalls'));
  });
});
