// @vitest-environment node
// Shapes: Launch Library 2.3.0 /launches/upcoming and /launches/previous with mode=detailed (ll.thespacedevs.com/docs).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LaunchScheduleArtifact } from '../../../../apiTypes.js';
import { __resetProviderUsage } from '../../lib/providerUsage.js';
import { __resetLaunches, launchWhen, readLaunch, spaceLaunchesTool } from './launches.js';

const NOW = Date.parse('2026-06-10T12:00:00Z');
const launch = (o: Record<string, unknown> = {}) => ({
  id: String(o.name ?? 'a'),
  name: 'Sample Rocket 2 | Test payload',
  net: '2026-06-12T04:30:00Z',
  net_precision: { name: 'Minute' },
  window_end: '2026-06-12T06:30:00Z',
  status: { id: 1, abbrev: 'Go' },
  launch_service_provider: { name: 'Sample Launch Company' },
  rocket: { configuration: { name: 'Sample Rocket', full_name: 'Sample Rocket 2' } },
  mission: { name: 'Test payload', type: 'Communications', description: 'A satellite for a test.', orbit: { name: 'Low Earth Orbit' } },
  pad: { name: 'Pad 4', latitude: 28.5, longitude: '-80.6', location: { name: 'Cape Example, FL, USA' } },
  image: { image_url: 'https://img.example/x.jpg', credit: 'A Photographer', license: { name: 'CC BY 4.0' } },
  vid_urls: [{ url: 'https://www.youtube.com/watch?v=b', priority: 20 }, { url: 'https://www.youtube.com/watch?v=a', priority: 1 }],
  webcast_live: false,
  ...o
});

let answer: (url: URL) => unknown;
let urls: URL[];
beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  __resetLaunches();
  __resetProviderUsage();
  urls = [];
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const url = new URL(input);
    urls.push(url);
    const body = answer(url);
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200 });
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const cardOf = (out: { artifacts?: { data: unknown }[] }) => out.artifacts![0].data as LaunchScheduleArtifact;

describe('readLaunch', () => {
  it('keeps what is known, the first broadcast, and a picture only with its maker and licence', () => {
    expect(readLaunch(launch())).toMatchObject({
      name: 'Test payload', rocket: 'Sample Rocket 2', known: 'minute', state: 'go', windowEnd: '2026-06-12T06:30:00.000Z', coords: { lat: 28.5, lng: -80.6 },
      watchUrl: 'https://www.youtube.com/watch?v=a', image: { credit: 'A Photographer, CC BY 4.0' }
    });
    expect(readLaunch(launch({ image: { image_url: 'https://img.example/x.jpg' } }))).not.toHaveProperty('image');
    expect(readLaunch(launch({ net: null }))).toBeNull();
  });
  it('keeps the chance the weather gives it, why it went wrong and where the first stage lands', () => {
    const stage = (success: boolean | null) => ({ configuration: { name: 'R' }, launcher_stage: [{ landing: { attempt: true, success, location: { name: 'Sample Barge' } } }] });
    expect(readLaunch(launch({ probability: 80, weather_concerns: 'Thick clouds', rocket: stage(null), failreason: 'no' }))).toMatchObject({ weatherChance: 80, weatherNote: 'Thick clouds', landing: { where: 'Sample Barge' } });
    const lost = readLaunch(launch({ status: { id: 4 }, probability: 80, failreason: 'The second stage did not start.', rocket: stage(false) }))!;
    expect(lost).toMatchObject({ reason: 'The second stage did not start.', landing: { where: 'Sample Barge', ok: false } });
    expect(lost).not.toHaveProperty('weatherChance');
    // The list writes -1 or nothing where nobody has said.
    expect(readLaunch(launch({ probability: -1, weather_concerns: null }))).not.toHaveProperty('weatherChance');
    expect(readLaunch(launch({ net: '2027-03-31T00:00:00Z', net_precision: { name: 'Quarter 1' } }))).toMatchObject({ until: '2027-03-31T00:00:00.000Z' });
  });
  it('says only as much of the time as is known', () => {
    const said = (p: string) => launchWhen(readLaunch(launch({ net_precision: { name: p } }))!);
    expect(said('Minute')).toBe('2026-06-12 04:30 UTC');
    expect(said('Day')).toBe('2026-06-12, hour not set');
    expect(said('Month')).toBe('in 2026-06, day not set');
    expect(said('Quarter 2')).toBe('some time from April to June 2026, date not set');
    expect(said('Half 1')).toBe('some time from January to June 2026, date not set');
    expect(said('Year')).toBe('some time in 2026, date not set');
    expect(said('Week')).toBe('in the week of 2026-06-12, date not set');
    expect(said('Decade')).toBe('about 2026, date not set');
    // The list puts such a launch on the last day of its stretch: never "not before" that month.
    expect(launchWhen(readLaunch(launch({ net: '2027-03-31T00:00:00Z', net_precision: { name: 'Quarter 1' } }))!)).toBe('some time from January to March 2027, date not set');
  });
});

describe('space_launches', () => {
  it('never calls a launch whose time is over the next one', async () => {
    answer = () => ({ results: [launch({ name: 'x | Old plan', mission: { name: 'Old plan' }, net: '2022-11-01T00:00:00Z', window_end: '2022-11-01T00:00:00Z' }), launch({ status: { id: 3 }, mission: { name: 'Flown' } }), launch()] });
    const out = await spaceLaunchesTool.execute({});
    expect(cardOf(out).launches.map((l) => l.name)).toEqual(['Test payload']);
    expect(out.artifacts![0].type).toBe('launch_schedule');
    expect(urls[0].href).toContain('ll.thespacedevs.com/2.3.0/launches/upcoming/');
  });

  it('a rough plan stands after the launches with a date, and "not before" is the first day it can be', async () => {
    const q3 = { mission: { name: 'Rough plan' }, net: '2026-09-30T00:00:00Z', net_precision: { name: 'Quarter 3' } };
    answer = () => ({ results: [launch(q3), launch({ mission: { name: 'August plan' }, net: '2026-08-20T00:00:00Z', net_precision: { name: 'Day' } })] });
    const out = await spaceLaunchesTool.execute({});
    expect(cardOf(out).launches.map((l) => [l.name, l.at.slice(0, 10)])).toEqual([['August plan', '2026-08-20'], ['Rough plan', '2026-07-01']]);
    expect(out.content).toContain('some time from July to September 2026, date not set');
    // Once the stretch has begun, today.
    __resetLaunches();
    vi.setSystemTime(Date.parse('2026-08-25T09:00:00Z'));
    expect(cardOf(await spaceLaunchesTool.execute({})).launches.map((l) => [l.name, l.at.slice(0, 10)])).toEqual([['Rough plan', '2026-08-25']]);
  });

  it('answers every question from one shared list, and looks further only for what is not in it', async () => {
    answer = (u) => ({ results: u.searchParams.get('search') ? [launch({ mission: { name: 'Far mission' }, net: '2027-02-01T00:00:00Z', net_precision: { name: 'Month' } })] : [launch(), launch({ launch_service_provider: { name: 'Other Agency' }, mission: { name: 'Other' } })] });
    await spaceLaunchesTool.execute({});
    expect(cardOf(await spaceLaunchesTool.execute({ about: 'other agency launches' })).launches.map((l) => l.name)).toEqual(['Other']);
    expect(urls).toHaveLength(1);
    expect(cardOf(await spaceLaunchesTool.execute({ about: 'Far' })).launches[0]).toMatchObject({ name: 'Far mission', known: 'month' });
    expect(urls).toHaveLength(2);
  });

  it('shows the last list with its time while the service is away, and a next step when there is none', async () => {
    answer = () => ({ results: [launch()] });
    await spaceLaunchesTool.execute({});
    vi.setSystemTime(NOW + 3_600_000);
    answer = () => new Response('Throttled by upstream', { status: 429 });
    const kept = await spaceLaunchesTool.execute({});
    expect(kept.content).toContain('This was read at 2026-06-10 12:00 UTC');
    expect(cardOf(kept).source.at).toBe('2026-06-10T12:00:00.000Z');
    const none = await spaceLaunchesTool.execute({ when: 'recent' });
    expect(none).toMatchObject({ failure: 'provider', nextStep: { routes: [{ kind: 'retry_tool', tool: 'space_launches' }, { kind: 'send' }] } });
    expect(none.content).not.toContain('Throttled');
  });

  it('says that nothing is planned instead of failing', async () => {
    answer = () => ({ results: [] });
    expect(await spaceLaunchesTool.execute({ about: 'Nobody' })).toMatchObject({ failure: 'empty' });
  });
});
