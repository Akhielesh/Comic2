// @vitest-environment node
// What the person keeps when part of a turn fails, and the plain-text tool protocol used by providers
// without native tools: answers appear as they are written and a tool call is never shown.
// The provider is a scripted fake; no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

type Step = { deltas?: string[]; result?: Partial<GenerateTextResult>; throws?: Error };
const fake = vi.hoisted(() => ({ requests: [] as GenerateTextRequest[], script: [] as Step[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest, onDelta?: (d: { content?: string }) => void): Promise<GenerateTextResult> => {
    fake.requests.push(req);
    const step = fake.script.shift() ?? { result: { text: 'done' } };
    for (const d of step.deltas ?? []) onDelta?.({ content: d });
    if (step.throws) throw step.throws;
    return { text: (step.deltas ?? []).join(''), model: req.model, usage: {}, ...step.result } as GenerateTextResult;
  };
  const provider = {
    generateText: async (req: GenerateTextRequest) => run(req),
    generateTextStream: async (req: GenerateTextRequest, _ctx: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta),
    generateImage: vi.fn(),
    listModels: vi.fn()
  };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('./chat.js');
const { makeProviderError, withPartialResult } = await import('./providers/errors.js');

const card = (place: string) => ({ content: `${place}: 21 degrees`, artifacts: [{ type: 'weather' as const, data: { place } }] });
const weather = {
  name: 'get_weather',
  description: 'weather',
  parameters: { type: 'object', properties: { place: { type: 'string' } } },
  execute: vi.fn(async (args: Record<string, unknown>) => card(String(args.place)))
};
const down = () => makeProviderError(503, 'OpenRouter stream failed: 503');
const calls = (...places: string[]) => ({ result: { text: '', toolCalls: places.map((place, i) => ({ id: `c${i}`, name: 'get_weather', arguments: JSON.stringify({ place }) })) } });
const openrouter = {
  provider: 'openrouter' as const,
  apiKey: undefined,
  model: 'vendor/smart',
  messages: [{ role: 'user' as const, content: 'Weather in Lisbon and Porto this week' }],
  tools: [weather] as never[]
};
const direct = { ...openrouter, provider: 'nvidia' as const, model: 'nvidia/test-model' };

beforeEach(() => {
  fake.requests = [];
  fake.script = [];
  weather.execute.mockClear();
});

describe('cards survive a failed write-up', () => {
  it('no model could write it up: the cards come back, marked partial, with one plain line', async () => {
    fake.script = [calls('Lisbon', 'Porto'), { throws: down() }, { throws: down() }, { throws: down() }];
    const out = await runChat({ ...openrouter, onDelta: () => undefined });
    expect(out).toMatchObject({ text: '', partial: true });
    expect(out.artifacts?.map((a) => (a.data as { place: string }).place)).toEqual(['Lisbon', 'Porto']);
    expect(out.notices?.some((n) => /could not write it up/.test(n.message))).toBe(true);
    // The lookups are not paid for twice.
    expect(weather.execute).toHaveBeenCalledTimes(2);
  });

  it('nothing to show: the failure stays a failure', async () => {
    fake.script = [{ throws: down() }, { throws: down() }, { throws: down() }];
    await expect(runChat({ ...openrouter, onDelta: () => undefined })).rejects.toMatchObject({ publicCode: expect.any(String) });
  });
});

describe('an answer that stopped part-way', () => {
  it('keeps the words, says it was cut, and is not written again by another model', async () => {
    const words = 'Tides are caused by the pull of the moon and, to a lesser degree, the sun. '.repeat(4);
    fake.script = [{ deltas: [words], throws: withPartialResult(new Error('socket closed'), { text: words, model: 'vendor/smart', usage: {} } as GenerateTextResult) }];
    const out = await runChat({ ...openrouter, tools: [], onDelta: () => undefined });
    expect(out.text.trim()).toBe(words.trim());
    expect(out.finishReason).toBe('cut');
    expect(fake.requests).toHaveLength(1);
  });

  it('the length limit is told apart from a finished answer', async () => {
    fake.script = [{ deltas: ['The first half'], result: { finishReason: 'length' } }];
    const out = await runChat({ ...openrouter, tools: [], onDelta: () => undefined });
    expect(out.finishReason).toBe('length');
    expect(out.notices?.map((n) => n.tool)).toEqual(['answer_end']);
  });

  it('a helper that hits its own limit puts no note under the person’s answer', async () => {
    fake.script = [{ deltas: ['Notes'], result: { finishReason: 'length' } }];
    const out = await runChat({ ...openrouter, tools: [], systemOverride: 'You are a researcher.' });
    expect(out).toMatchObject({ finishReason: 'length' });
    expect(out.notices).toBeUndefined();
  });
});

describe('a provider without native tools', () => {
  it('shows the answer as it is written', async () => {
    fake.script = [{ deltas: ['Lisbon is ', 'sunny.'] }];
    const seen: string[] = [];
    const out = await runChat({ ...direct, onDelta: (d) => d.content && seen.push(d.content) });
    expect(seen).toEqual(['Lisbon is ', 'sunny.']);
    expect(out.text).toBe('Lisbon is sunny.');
  });

  it('runs several calls at once and never shows them', async () => {
    fake.script = [
      { deltas: ['{"tool_calls": [{"name": "get_weather", "arguments": {"place": "Lisbon"}}, ', '{"name": "get_weather", "arguments": {"place": "Porto"}}]}'] },
      { deltas: ['Both are ', 'mild.'] }
    ];
    let running = 0;
    let together = 0;
    weather.execute.mockImplementation(async (args) => {
      running += 1;
      together = Math.max(together, running);
      await new Promise((r) => setTimeout(r, 10));
      running -= 1;
      return card(String(args.place));
    });
    const seen: string[] = [];
    const keys: string[] = [];
    const out = await runChat({ ...direct, onDelta: (d) => d.content && seen.push(d.content), onArtifact: (a) => keys.push(a.key) });
    expect(together).toBe(2);
    expect(seen.join('')).toBe('Both are mild.');
    expect(out.text).toBe('Both are mild.');
    expect(out.artifacts).toHaveLength(2);
    expect([...keys].sort()).toEqual(out.artifactKeys);
  });

  it('a line of prose before the calls changes nothing: both run and the JSON is never shown', async () => {
    fake.script = [
      { deltas: ['Let me look up both. ', '{"tool_', 'calls', '": [{"name": "get_weather", "arguments": {"place": "Lisbon"}}, {"name": "get_weather", "arguments": {"place": "Porto"}}]}'] },
      { deltas: ['Both are mild.'] }
    ];
    const seen: string[] = [];
    const out = await runChat({ ...direct, onDelta: (d) => d.content && seen.push(d.content) });
    expect(weather.execute).toHaveBeenCalledTimes(2);
    expect(seen.join('')).toBe('Let me look up both. Both are mild.');
    expect(out.text).toBe('Both are mild.');
  });

  it('a JSON list the person asked for is the answer: one call, no tool, shown whole', async () => {
    const cast = '[{"name": "Ana", "role": "pilot"}, {"name": "Bo", "role": "cook"}]';
    fake.script = [{ deltas: [cast] }];
    const seen: string[] = [];
    const out = await runChat({ ...direct, onDelta: (d) => d.content && seen.push(d.content) });
    expect(fake.requests).toHaveLength(1);
    expect(seen.join('')).toBe(cast);
    expect(out.text).toBe(cast);
    expect(out.notices).toBeUndefined();
  });

  it('a model that still asks for a tool on the last round is asked for words: the call is never the answer', async () => {
    const call = (n: number) => `{"tool_call": {"name": "get_weather", "arguments": {"place": "Town ${n}"}}}`;
    weather.execute.mockResolvedValue({ content: 'no data' } as never);
    fake.script = [...Array.from({ length: 10 }, (_, n) => ({ deltas: [call(n)] })), { deltas: ['I could not find it.'] }];
    const seen: string[] = [];
    const out = await runChat({ ...direct, onDelta: (d) => d.content && seen.push(d.content) });
    expect(weather.execute).toHaveBeenCalledTimes(9);
    expect(out).toMatchObject({ finishReason: 'steps', openTasks: [{ tool: 'get_weather', query: 'Town 9' }] });
    expect(out.text).toBe('I could not find it.');
    expect(seen.join('')).toBe('I could not find it.');
  });
});
