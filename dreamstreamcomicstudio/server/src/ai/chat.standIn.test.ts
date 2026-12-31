// @vitest-environment node
// The service itself fails in the middle of a chat turn: another service writes the answer from what is there, without
// tools, once, and only when the route lets one. Two scripted services stand behind the gateway; no network.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatAttempt, ChatStatusEvent } from '../../../shared/chatStream.js';
import type { ChatTool } from './tools/registry.js';
import type { ChatMessage, GenerateTextRequest, GenerateTextResult } from './providers/types.js';
import type { StandIn, StandInNeed } from './standIns.js';

vi.mock('../lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
type Step = { throws: unknown; says?: string; thinks?: string } | Partial<GenerateTextResult>;
const fake = vi.hoisted(() => ({
  own: false,
  scripts: {} as Record<string, unknown[]>,
  asked: [] as { provider: string; key: string; req: Record<string, unknown> }[]
}));
vi.mock('./gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./gateway.js')>();
  const service = (id: string) => {
    const run = async (req: GenerateTextRequest, ctx: { apiKey: string }, onDelta?: (d: { content?: string; reasoning?: string }) => void): Promise<GenerateTextResult> => {
      fake.asked.push({ provider: id, key: ctx.apiKey, req: { ...req, messages: [...req.messages] } });
      const step = (fake.scripts[id]?.shift() ?? { text: `answer from ${id}` }) as Step;
      if ('throws' in step) {
        if (step.thinks) onDelta?.({ reasoning: step.thinks });
        if (step.says) onDelta?.({ content: step.says });
        throw step.throws;
      }
      const reply = { text: `answer from ${id}`, model: req.model, usage: {}, ...step } as GenerateTextResult;
      if (reply.text) onDelta?.({ content: reply.text });
      return reply;
    };
    return { id, generateText: run, generateTextStream: run, generateImage: vi.fn(), listModels: vi.fn() };
  };
  return {
    ...actual,
    getProvider: (id: string) => service(id),
    resolveProviderContext: (key: string) => ({ apiKey: key, byok: fake.own })
  };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/telemetryAnalytics.js', () => ({ getRecentTextOutcomes: async () => [] }));

const { runChat } = await import('./chat.js');
const { makeProviderError } = await import('./providers/errors.js');
const { __resetSharedKeyCircuit, isProviderRefused, markProviderRefused } = await import('./providerCircuit.js');
const { __resetTextModelHealth } = await import('./textModelHealth.js');

const unreachable = () => new TypeError('fetch failed');
const fault = () => makeProviderError(502, 'OpenRouter stream failed: 502 upstream', { byok: fake.own });
const refusedKey = () => makeProviderError(401, 'OpenRouter stream failed: 401 no', { byok: fake.own });
const capped = () => makeProviderError(402, 'OpenRouter stream failed: 402 Insufficient credits', { byok: false });

const other: StandIn = {
  provider: 'openai',
  apiKey: 'second-key',
  model: 'small-model',
  own: false,
  price: { promptPerToken: 0.000001, completionPerToken: 0.000002 }
};
const lookup: ChatTool = {
  name: 'get_weather',
  description: 'weather',
  parameters: { type: 'object', properties: {} },
  execute: async () => ({ content: 'Mild, 18 degrees in the invented town.' })
};
const callsTool = { text: '', toolCalls: [{ id: 'c1', name: 'get_weather', arguments: '{}' }] };

const turn = async (extra: Record<string, unknown> = {}) => {
  const seen = { needs: [] as StandInNeed[], attempts: [] as ChatAttempt[], status: [] as ChatStatusEvent[], resets: 0, words: '' };
  const result = await runChat({
    provider: 'openrouter',
    apiKey: 'first-key',
    model: 'vendor/smart',
    fallbackModels: ['vendor/smart', 'vendor/next'],
    messages: [{ role: 'user', content: 'What is the weather in the invented town?' }],
    onDelta: (d: { content?: string }) => {
      seen.words += d.content ?? '';
    },
    onReset: () => {
      seen.resets += 1;
      seen.words = '';
    },
    onAttempt: (a: ChatAttempt) => seen.attempts.push(a),
    onStatus: (e: ChatStatusEvent) => seen.status.push(e),
    standIn: async (need: StandInNeed) => {
      seen.needs.push(need);
      return other;
    },
    ...extra
  } as never);
  return { ...seen, result };
};
const order = () => fake.asked.map((a) => a.provider);

beforeEach(() => {
  fake.own = false;
  fake.scripts = {};
  fake.asked = [];
  __resetTextModelHealth();
  __resetSharedKeyCircuit();
});

describe('another service takes the turn over', () => {
  it('at once when the first cannot be reached: its second model is not waited for', async () => {
    fake.scripts.openrouter = [{ throws: unreachable() }];
    const t = await turn();
    expect(order()).toEqual(['openrouter', 'openai']);
    expect(fake.asked[1].key).toBe('second-key');
    expect(t.result).toMatchObject({ text: 'answer from openai', provider: 'openai', model: 'small-model' });
    expect(t.attempts.map((a) => [a.provider, a.ok])).toEqual([['openrouter', false], ['openai', true]]);
    expect(t.status).toContainEqual(expect.objectContaining({ phase: 'switching', provider: 'openai', from: 'vendor/smart', reason: 'MODEL_DOWN' }));
  });

  it('after a second fault in a row, not after one busy model', async () => {
    fake.scripts.openrouter = [{ throws: fault() }];
    expect((await turn()).result.text).toBe('answer from openrouter');
    expect(order()).toEqual(['openrouter', 'openrouter']);
    fake.asked = [];
    fake.scripts.openrouter = [{ throws: fault() }, { throws: fault() }];
    expect((await turn()).result.text).toBe('answer from openai');
    expect(order()).toEqual(['openrouter', 'openrouter', 'openai']);
  });

  it('DreamStream’s own refused key: passed over from now on, and the words blame nobody', async () => {
    fake.scripts.openrouter = [{ throws: refusedKey() }];
    const t = await turn();
    expect(order()).toEqual(['openrouter', 'openai']);
    expect(isProviderRefused('openrouter')).toBe(true);
    const note = t.result.notices?.find((n) => n.tool === 'chat_source');
    expect(note?.message).toBe('OpenRouter is not answering DreamStream right now, so small-model answered through OpenAI.');
    expect(JSON.stringify(t.result.notices)).not.toMatch(/key/i);
  });

  it('a working answer ends the passing over', async () => {
    markProviderRefused('openrouter');
    await turn();
    expect(isProviderRefused('openrouter')).toBe(false);
  });

  it('a person’s own refused key is theirs to fix: nobody takes over and nothing is marked', async () => {
    fake.own = true;
    fake.scripts.openrouter = [{ throws: refusedKey() }];
    await expect(turn()).rejects.toMatchObject({ publicCode: 'PROVIDER_KEY_REJECTED' });
    expect(order()).toEqual(['openrouter']);
    expect(isProviderRefused('openrouter')).toBe(false);
  });

  it('writes from what the tools had already found, without tools of its own', async () => {
    fake.scripts.openrouter = [callsTool, { throws: unreachable() }];
    const t = await turn({ tools: [lookup] });
    expect(t.needs).toEqual([expect.objectContaining({ code: 'MODEL_DOWN', gathered: true, connected: false })]);
    const sent = fake.asked[2].req as { tools?: unknown; messages: ChatMessage[] };
    expect(sent.tools).toBeUndefined();
    expect(sent.messages.some((m) => m.role === 'tool' || m.tool_calls)).toBe(false);
    const system = String(sent.messages[0].content);
    expect(system).not.toContain('LIVE TOOLS this turn');
    expect(system).toContain('No tools are available for this answer');
    expect(sent.messages.map((m) => String(m.content)).join('\n')).toContain('Mild, 18 degrees');
    expect(t.result.notices?.find((n) => n.tool === 'chat_source')?.message).toContain('from what had been found so far');
  });

  it('thinking that was on screen is taken back; words are kept and nobody writes over them', async () => {
    fake.scripts.openrouter = [{ throws: unreachable(), thinks: 'Let me see' }];
    expect((await turn()).resets).toBe(1);
    fake.asked = [];
    fake.scripts.openrouter = [{ throws: unreachable(), says: 'The weather is' }];
    await expect(turn()).rejects.toThrow('fetch failed');
    expect(order()).toEqual(['openrouter']);
  });

  it('its cost is told at its list price when the service reports none', async () => {
    fake.scripts.openrouter = [{ throws: unreachable() }];
    fake.scripts.openai = [{ usage: { promptTokens: 1_000, completionTokens: 500 } }];
    const t = await turn();
    expect((t.result.usage as { providerCostUsd?: number }).providerCostUsd).toBeCloseTo(0.002, 6);
  });

  it('is asked once a turn: when it fails too, that is the failure', async () => {
    fake.scripts.openrouter = [{ throws: unreachable() }];
    fake.scripts.openai = [{ throws: unreachable() }];
    await expect(turn()).rejects.toThrow('fetch failed');
    expect(order()).toEqual(['openrouter', 'openai']);
  });
});

describe('a second look that fails', () => {
  it('leaves the answer to the service that wrote it, not to the one that could not help', async () => {
    const DENIED = "I'm sorry, but I can't check live stock prices. I don't have access to real-time market data.";
    const asked = 'What is NVDA trading at right now?';
    const state = { signedIn: true, withheld: false, linked: [], connectable: [], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true };
    const stock: ChatTool = { ...lookup, name: 'get_stock' };
    fake.scripts.openrouter = [{ text: DENIED }, { throws: unreachable() }];
    fake.scripts.openai = [{ throws: unreachable() }];
    const t = await turn({ messages: [{ role: 'user', content: asked }], tools: [lookup], capability: { state, asked, resolve: (name: string) => (name === 'get_stock' ? stock : null) } });
    expect(order()).toEqual(['openrouter', 'openrouter', 'openai']);
    expect(t.result.text).toContain(DENIED);
    expect(t.result.model).toBe('vendor/smart');
    expect(t.result.provider).toBeUndefined();
    expect(t.result.notices?.some((n) => n.tool === 'chat_source')).not.toBe(true);
  });
});

describe('nobody takes over', () => {
  it('when the hold cannot pay for it', async () => {
    fake.scripts.openrouter = [{ throws: unreachable() }];
    await expect(turn({ fallbackModels: undefined, budget: { holdUsd: 0.0001, callUsd: async () => 0 } })).rejects.toThrow('fetch failed');
    expect(order()).toEqual(['openrouter']);
  });

  it('for "only this model", and when the route names nobody', async () => {
    fake.scripts.openrouter = [{ throws: unreachable() }];
    await expect(turn({ onlyThisModel: true })).rejects.toThrow();
    fake.scripts.openrouter = [{ throws: unreachable() }, { throws: unreachable() }];
    await expect(turn({ standIn: async () => null })).rejects.toThrow();
    expect(order()).not.toContain('openai');
  });

  it('for a message that was declined', async () => {
    fake.scripts.openrouter = [{ throws: makeProviderError(403, 'OpenRouter stream failed: 403 flagged by moderation', { byok: false }) }];
    await expect(turn()).rejects.toThrow();
    expect(order()).toEqual(['openrouter']);
  });
});

describe('the shared key has no paid room left', () => {
  it('whoever is asked to help is told whether the turn has spent anything', async () => {
    fake.scripts.openrouter = [{ throws: capped() }];
    expect((await turn()).needs).toEqual([expect.objectContaining({ code: 'PLATFORM_CAPPED', gathered: false, spent: false })]);
    fake.scripts.openrouter = [{ text: '' }, { throws: capped() }];
    expect((await turn({ fallbackModel: 'vendor/net' })).needs).toEqual([expect.objectContaining({ code: 'PLATFORM_CAPPED', gathered: false, spent: true })]);
  });

  it('a free stand-in is asked on free models only', async () => {
    fake.scripts.openrouter = [callsTool, { throws: capped() }];
    const free: StandIn = { provider: 'openrouter', apiKey: 'first-key', model: 'vendor/a:free', models: ['vendor/a:free', 'vendor/b:free'], own: false, free: true };
    const t = await turn({ tools: [lookup], fallbackModel: 'vendor/net', standIn: async () => free });
    expect(fake.asked[2].req).toMatchObject({ model: 'vendor/a:free', models: ['vendor/a:free', 'vendor/b:free'], freeOnly: true });
    expect(fake.asked[2].req.fallbackModel).toBeUndefined();
    expect(t.result.notices?.find((n) => n.tool === 'chat_source')?.message).toContain('a free model, answered');
  });

  it('a chat that may hold connected content is asked of private endpoints only', async () => {
    fake.scripts.openai = [{ throws: unreachable() }];
    const gateway: StandIn = { provider: 'openrouter', apiKey: 'first-key', model: 'vendor/smart', own: false, privateData: true };
    await turn({ provider: 'openai', model: 'small-model', fallbackModels: undefined, standIn: async () => gateway });
    expect(fake.asked[1]).toMatchObject({ provider: 'openrouter', req: { dataCollection: 'deny' } });
  });
});
