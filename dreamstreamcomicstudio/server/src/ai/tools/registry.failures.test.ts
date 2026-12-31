// @vitest-environment node
// A live tool that got nothing says which kind of nothing it is, so the chat can offer the way that fits (ai/capability/
// nextRoutes.ts), and never hands the model or the person the words of the failure as if they were an answer.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const weather = vi.hoisted(() => ({ getWeatherDetailed: vi.fn() }));
vi.mock('./weather.js', async (original) => ({ ...(await original<object>()), ...weather }));

const { resolveTools } = await import('./registry.js');
const run = (name: string, args: Record<string, unknown>, signal?: AbortSignal) => resolveTools([name])[0].execute(args, signal);
const oslo = { weather: { location: 'Oslo', current: { temp: 4, condition: 'Rain' }, hourly: [], daily: [], units: 'metric' }, source: 'met' };

beforeEach(() => {
  weather.getWeatherDetailed.mockReset();
});

describe('get_weather', () => {
  it('a place nobody knows is an empty answer, a silent service is not, and neither invites a guess', async () => {
    weather.getWeatherDetailed.mockRejectedValueOnce(new Error('Couldn\'t find "Osloo".'));
    expect(await run('get_weather', { location: 'Osloo' })).toMatchObject({ failure: 'empty', notice: { message: 'No place called "Osloo" was found.' } });
    weather.getWeatherDetailed.mockRejectedValueOnce(new Error('fetch failed 503 https://internal.example/v2?key=abc'));
    const out = await run('get_weather', { location: 'Oslo' });
    expect(out.failure).toBe('provider');
    expect(out.content).toContain('Do not give a forecast from memory');
    expect(JSON.stringify(out)).not.toMatch(/key=abc|internal\.example/);
  });

  it('asks for a place when none came', async () => {
    expect((await run('get_weather', {})).failure).toBe('input');
  });
});

describe('create_monitor', () => {
  it('starts empty, and says so, when the source is only silent now', async () => {
    weather.getWeatherDetailed.mockRejectedValue(new Error('fetch failed 503'));
    const out = await run('create_monitor', { tool: 'get_weather', args: { location: 'Oslo' }, intervalSec: 60 });
    expect(out.artifacts).toMatchObject([{ type: 'live_monitor', data: { tool: 'get_weather', args: { location: 'Oslo' }, intervalSec: 60 } }]);
    expect(out.artifacts?.[0].data).not.toHaveProperty('artifact');
    expect(out.artifacts?.[0].data).not.toHaveProperty('asOf');
    expect(out.content).toMatch(/NO reading yet.*give no value/);
    expect(out.failure).toBeUndefined();
  });

  it('is not started for something that is not there, or for a tool nobody can read again', async () => {
    weather.getWeatherDetailed.mockRejectedValue(new Error('Couldn\'t find "Osloo".'));
    const out = await run('create_monitor', { tool: 'get_weather', args: { location: 'Osloo' } });
    expect(out.artifacts).toBeUndefined();
    expect(out.failure).toBe('empty');
    expect((await run('create_monitor', { tool: 'generate_image' })).failure).toBe('input');
  });

  it('carries the reading when there is one', async () => {
    weather.getWeatherDetailed.mockResolvedValue(oslo);
    const out = await run('create_monitor', { tool: 'get_weather', args: { location: 'Oslo' } });
    expect(out.artifacts?.[0].data).toMatchObject({ artifact: { type: 'weather', origin: { tool: 'get_weather' } } });
  });
});

describe('create_widget_stack', () => {
  it('keeps each name with its own card, says when they were read, and leaves out the one with nothing to show', async () => {
    weather.getWeatherDetailed.mockImplementation(async (place: string) => {
      if (place === 'Osloo') throw new Error('Couldn\'t find "Osloo".');
      return { ...oslo, weather: { ...oslo.weather, location: place } };
    });
    const out = await run('create_widget_stack', {
      items: [{ tool: 'get_weather', args: { location: 'Osloo' }, label: 'Gone' }, { tool: 'get_weather', args: { location: 'Oslo' }, label: 'Home' }, { tool: 'get_weather', args: { location: 'Bergen' } }]
    });
    const data = out.artifacts?.[0].data as { items: { data: { location: string } }[]; labels: string[]; readAt: string };
    expect(data.items.map((i) => i.data.location)).toEqual(['Oslo', 'Bergen']);
    expect(data.labels).toEqual(['Home', '']);
    expect(Number.isNaN(Date.parse(data.readAt))).toBe(false);
    expect(out.notice?.message).toBe('One card had nothing to show and was left out.');
  });
});

describe('tools that need more to go on', () => {
  it('say so as a call to put right, not as something that cannot be done', async () => {
    for (const [name, args] of [['show_map', {}], ['get_directions', { from: 'Oslo' }], ['create_widget_stack', { items: [] }]] as const) {
      expect((await run(name, args)).failure, name).toBe('input');
    }
  });
});
