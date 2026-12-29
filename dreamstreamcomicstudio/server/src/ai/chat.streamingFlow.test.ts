// @vitest-environment node
// The chat engine's streaming flow (2026-12 speed/quality pass):
//   - pre-tool narration ("Let me look that up…") is held back and dropped when the call ends in
//     tool calls, so nothing flashes on screen and gets wiped; a real answer is released at once;
//   - the web plugin grounds the FIRST call of a turn only, never every tool round;
//   - on Auto (autoRouted) a routine reroute to the fallback is not shown as "your selected model".
// No network: the provider is a scripted fake behind the gateway.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

type Step = { deltas?: string[]; result: Partial<GenerateTextResult> } | { throws: Error };
const fake = vi.hoisted(() => ({ requests: [] as GenerateTextRequest[], script: [] as Step[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest, onDelta?: (d: { content?: string }) => void): Promise<GenerateTextResult> => {
    fake.requests.push(req);
    const step = fake.script.shift() ?? { result: { text: 'done' } };
    if ('throws' in step) throw step.throws;
    for (const d of step.deltas ?? []) onDelta?.({ content: d });
    return { text: '', model: req.model, usage: {}, ...step.result } as GenerateTextResult;
  };
  const provider = {
    id: 'openrouter',
    generateText: vi.fn(async (req: GenerateTextRequest) => run(req)),
    generateTextStream: vi.fn(async (req: GenerateTextRequest, _ctx: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta)),
    generateImage: vi.fn(),
    listModels: vi.fn()
  };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('./chat.js');

const echoTool = {
  name: 'web_search',
  description: 'search',
  parameters: { type: 'object', properties: { query: { type: 'string' } } },
  execute: vi.fn(async () => ({ content: 'result: tides are caused by the moon' }))
};

const base = {
  provider: 'openrouter' as const,
  apiKey: 'k',
  model: 'vendor/smart',
  messages: [{ role: 'user' as const, content: 'latest news on tides research' }],
  tools: [echoTool]
};

beforeEach(() => {
  fake.requests = [];
  fake.script = [];
  echoTool.execute.mockClear();
});

describe('runChat: pre-tool narration is held, never flashed', () => {
  it('drops a short narration that precedes a tool call and streams the real answer', async () => {
    fake.script = [
      { deltas: ['Let me ', 'look that up…'], result: { text: 'Let me look that up…', toolCalls: [{ id: 'c1', name: 'web_search', arguments: '{"query":"tides"}' }] } },
      { deltas: ['Tides are ', 'driven by the moon.'], result: { text: 'Tides are driven by the moon.' } }
    ];
    const seen: string[] = [];
    const resets: number[] = [];
    const out = await runChat({ ...base, onDelta: (d) => d.content && seen.push(d.content), onReset: () => resets.push(1) });
    expect(seen.join('')).toBe('Tides are driven by the moon.');
    expect(seen.join('')).not.toContain('Let me look');
    expect(out.text).toBe('Tides are driven by the moon.');
    expect(echoTool.execute).toHaveBeenCalledTimes(1);
  });

  it('releases a short final answer at the end of the call (no tool call)', async () => {
    fake.script = [{ deltas: ['Hi ', 'there.'], result: { text: 'Hi there.' } }];
    const seen: string[] = [];
    await runChat({ ...base, onDelta: (d) => d.content && seen.push(d.content) });
    expect(seen.join('')).toBe('Hi there.');
  });

  it('streams a long answer live once it passes the hold window', async () => {
    const long = 'x'.repeat(300);
    fake.script = [{ deltas: [long.slice(0, 150), long.slice(150), ' tail'], result: { text: `${long} tail` } }];
    const seen: string[] = [];
    await runChat({ ...base, onDelta: (d) => d.content && seen.push(d.content) });
    expect(seen.join('')).toBe(`${long} tail`);
    // Released as soon as the hold filled, then the tail streamed on its own.
    expect(seen[seen.length - 1]).toBe(' tail');
  });

  it('streams immediately when the call carries no tools', async () => {
    fake.script = [{ deltas: ['A', 'B'], result: { text: 'AB' } }];
    const seen: string[] = [];
    await runChat({ ...base, tools: [], onDelta: (d) => d.content && seen.push(d.content) });
    expect(seen).toEqual(['A', 'B']);
  });
});

describe('runChat: one web search per turn', () => {
  it('sends the web plugin on the first call only, not on the tool rounds', async () => {
    fake.script = [
      { result: { text: '', toolCalls: [{ id: 'c1', name: 'web_search', arguments: '{"query":"tides"}' }] } },
      { result: { text: '', toolCalls: [{ id: 'c2', name: 'web_search', arguments: '{"query":"moon"}' }] } },
      { result: { text: 'answer' } }
    ];
    await runChat({ ...base, webSearch: true });
    expect(fake.requests).toHaveLength(3);
    expect(fake.requests[0].webSearch).toBe(true);
    expect(fake.requests[1].webSearch).toBeFalsy();
    expect(fake.requests[2].webSearch).toBeFalsy();
  });
});

describe('runChat: reroute notices respect Auto', () => {
  const timeout = Object.assign(new Error('The model took too long to respond (timed out).'), { publicCode: 'MODEL_TIMEOUT' });

  it('a pinned model that times out says so on the reply', async () => {
    fake.script = [{ throws: timeout }, { result: { text: 'fast answer' } }];
    const out = await runChat({ ...base, tools: [], fallbackModel: 'vendor/fast' });
    expect(out.text).toBe('fast answer');
    expect(out.notices).toEqual([expect.objectContaining({ tool: 'model_switched', message: expect.stringMatching(/did not answer in time, so vendor\/fast answered instead/) })]);
  });

  it('on Auto the same reroute stays off the reply', async () => {
    fake.script = [{ throws: timeout }, { result: { text: 'fast answer' } }];
    const out = await runChat({ ...base, tools: [], fallbackModel: 'vendor/fast', autoRouted: true });
    expect(out.text).toBe('fast answer');
    expect(out.notices ?? []).toEqual([]);
  });
});
