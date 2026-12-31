// @vitest-environment node
// Every tool of the app is within reach of every turn: the ones that fit the message are on the table, the rest is
// named and comes when the model asks. The provider is a scripted fake; no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

const fake = vi.hoisted(() => ({ requests: [] as GenerateTextRequest[], script: [] as Partial<GenerateTextResult>[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest): Promise<GenerateTextResult> => {
    fake.requests.push({ ...req, messages: [...(req.messages ?? [])] });
    return { text: '', model: req.model, usage: {}, ...(fake.script.shift() ?? { text: 'done' }) } as GenerateTextResult;
  };
  const provider = { generateText: run, generateTextStream: async (req: GenerateTextRequest) => run(req), generateImage: vi.fn(), listModels: vi.fn() };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../config.js', async (original) => ({ ...(await original<object>()), JSON_TOOL_PROTOCOL_ENABLED: true }));

const { runChat } = await import('./chat.js');
const { pictureAddress } = await import('../../../shared/pagePictures.js');

const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg';
const tool = (name: string, description: string, out: object = { content: `${name} says hello` }) => ({
  name,
  description,
  parameters: { type: 'object', properties: { city: { type: 'string' } } },
  execute: vi.fn(async () => out)
});
const search = tool('web_search', 'Search the web.');
const weather = tool('get_weather', 'Get the weather of a place.');
const quakes = tool('earthquakes', 'Recent earthquakes.');
const draw = tool('generate_image', 'Draw a picture.', { content: 'Drawn.', images: [{ url: PICTURE, title: 'a lighthouse at dusk' }] });
const base = { provider: 'openrouter' as const, apiKey: undefined, model: 'vendor/smart', tools: [search] as never[], spareTools: [weather, quakes, draw] as never[] };
const ask = (content: string) => [{ role: 'user' as const, content }];
const call = (name: string, args: object = {}): Partial<GenerateTextResult> => ({ toolCalls: [{ id: `c${name}`, name, arguments: JSON.stringify(args) }] });
const offered = (i: number) => (fake.requests[i].tools ?? []).map((t) => t.function.name);
const said = (i: number) => (fake.requests[i].messages ?? []).map((m) => String(m.content ?? '')).join('\n');

beforeEach(() => {
  fake.requests = [];
  fake.script = [];
  for (const t of [search, weather, quakes, draw]) t.execute.mockClear();
});

describe('tools within reach', () => {
  it('starts with the few that fit, and names the rest', async () => {
    await runChat({ ...base, messages: ask('tell me about Lisbon') });
    expect(offered(0)).toEqual(['web_search', 'more_tools']);
    const list = fake.requests[0].tools![1].function.description;
    for (const t of [weather, quakes, draw]) expect(list).toContain(t.name);
  });

  it('brings a tool the model asks for, and runs it on the next step', async () => {
    fake.script = [call('more_tools', { names: ['get_weather'] }), call('get_weather', { city: 'Lisbon' }), { text: 'Sunny.' }];
    const out = await runChat({ ...base, messages: ask('tell me about Lisbon') });
    expect(offered(1)).toEqual(['web_search', 'more_tools', 'get_weather']);
    expect(weather.execute).toHaveBeenCalledTimes(1);
    expect(out.text).toBe('Sunny.');
    // Finding a tool is no step of the answer.
    expect(out.toolEvents?.map((e) => e.tool)).toEqual(['get_weather']);
  });

  it('runs a tool called straight by its name in the list', async () => {
    fake.script = [call('earthquakes'), { text: 'Two.' }];
    const out = await runChat({ ...base, messages: ask('is the ground shaking') });
    expect(quakes.execute).toHaveBeenCalledTimes(1);
    expect(out.toolEvents?.[0]).toMatchObject({ tool: 'earthquakes', ok: true });
    expect(offered(1)).toContain('earthquakes');
  });

  it('still refuses a tool nobody offered', async () => {
    fake.script = [call('gmail_search'), { text: 'I cannot.' }];
    const out = await runChat({ ...base, messages: ask('what did my boss write') });
    expect(out.toolEvents?.[0]).toMatchObject({ tool: 'gmail_search', ok: false });
  });

  it('knows what is on the table: a tool that is there is to be called, not replaced by others', async () => {
    fake.script = [call('more_tools', { names: ['web_search'] }), { text: 'Fine.' }];
    await runChat({ ...base, messages: ask('tell me about Lisbon') });
    expect(said(1)).toContain('On the table already, call it now: web_search.');
    expect(offered(1)).toEqual(['web_search', 'more_tools']);
  });

  it('is not offered where there is nothing more', async () => {
    await runChat({ ...base, spareTools: [], messages: ask('tell me about Lisbon') });
    expect(offered(0)).toEqual(['web_search']);
  });

  it('works for a model that is told its tools in words', async () => {
    fake.script = [
      { text: '{"tool_call": {"name": "more_tools", "arguments": {"names": ["get_weather"]}}}' },
      { text: '{"tool_call": {"name": "get_weather", "arguments": {"city": "Lisbon"}}}' },
      { text: 'Sunny.' }
    ];
    const out = await runChat({ ...base, provider: 'nvidia' as never, messages: ask('tell me about Lisbon') });
    expect(said(0)).toContain('more_tools');
    expect(said(1)).toContain('"city"');
    expect(weather.execute).toHaveBeenCalledTimes(1);
    expect(out.text).toBe('Sunny.');
  });

  it('has room for a long piece of work: twelve steps and the answer', async () => {
    fake.script = [...Array.from({ length: 12 }, () => call('web_search', { q: 'x' })), { text: 'Built.' }];
    const out = await runChat({ ...base, messages: ask('build it') });
    expect(out.text).toBe('Built.');
    expect(out.notices?.some((n) => n.tool === 'step_limit') ?? false).toBe(false);
  });
});

describe('a lookup that failed', () => {
  const table = { ...base, tools: [search, weather] as never[], spareTools: [] };
  const failing = () => weather.execute.mockRejectedValueOnce(new Error('No answer from the weather service'));

  it('warns of nothing once the same call has worked, and stays a step that failed', async () => {
    failing();
    fake.script = [call('get_weather', { city: 'Berlin' }), call('get_weather', { city: 'Berlin' }), { text: 'Rain.' }];
    const out = await runChat({ ...table, messages: ask('weather in Berlin') });
    expect(out.notices).toBeUndefined();
    expect(out.toolEvents?.map((e) => e.ok)).toEqual([false, true]);
  });

  it('is still told when only another call worked', async () => {
    failing();
    fake.script = [call('get_weather', { city: 'Berlin' }), call('get_weather', { city: 'Paris' }), { text: 'Sun in Paris.' }];
    const out = await runChat({ ...table, messages: ask('weather in Berlin and Paris') });
    expect(out.notices).toEqual([expect.objectContaining({ tool: 'get_weather', level: 'error', message: 'Stopped on an error' })]);
    // The reason is for the model.
    expect(JSON.stringify(out.toolEvents)).not.toContain('weather service');
  });

  it('takes back only its own warning', async () => {
    failing();
    search.execute.mockRejectedValueOnce(new Error('Search is down'));
    fake.script = [call('get_weather', { city: 'Berlin' }), call('web_search', { q: 'Berlin' }), call('get_weather', { city: 'Berlin' }), { text: 'Rain.' }];
    const out = await runChat({ ...table, messages: ask('weather in Berlin') });
    expect(out.notices?.map((n) => n.tool)).toEqual(['web_search']);
  });
});

describe('pictures for what is being built', () => {
  const site = { ...base, website: { mode: 'new' as const } };

  it('a picture made on the way comes back as a short address, never as its data', async () => {
    fake.script = [call('generate_image', { prompt: 'a lighthouse' }), { text: 'Here.' }];
    const out = await runChat({ ...site, messages: ask('make a site for our lighthouse') });
    expect(said(1)).toContain(`${pictureAddress(PICTURE)} (a lighthouse at dusk)`);
    expect(said(1)).not.toContain('base64');
    expect(out.images?.[0].url).toBe(PICTURE);
  });

  it('the pictures of the chat are named to it', async () => {
    await runChat({ ...site, pictures: [{ address: 'picture:0a1b2c3d', what: 'attached by the user, shop.jpg' }], messages: ask('make a site with my photo') });
    expect(said(0)).toContain('picture:0a1b2c3d (attached by the user, shop.jpg)');
  });

  it('an ordinary answer hears of neither', async () => {
    fake.script = [call('generate_image', { prompt: 'a lighthouse' }), { text: 'Here.' }];
    await runChat({ ...base, pictures: [{ address: 'picture:0a1b2c3d', what: 'x' }], messages: ask('draw a lighthouse') });
    expect(said(1)).not.toContain('picture:');
  });
});
