// @vitest-environment node
// code-chat-stop-keeps-spending (engine half): a stopped turn (the client's connection closed —
// Stop, deleting the chat, a reload, a closed tab) starts no further model call or tool round, and
// throws TurnStoppedError carrying only what it had spent, so the route settles that and releases
// the rest. Before the fix runChat used its signal only for tool calls and ran every round anyway.
// No network: the provider is a fake behind the gateway.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';

type Step = (req: GenerateTextRequest) => Partial<GenerateTextResult> | Error;
const fake = vi.hoisted(() => ({ steps: [] as Step[], requests: [] as GenerateTextRequest[] }));

const answer = (req: GenerateTextRequest): GenerateTextResult => {
  fake.requests.push(req);
  const step = fake.steps.shift();
  const out = step ? step(req) : { text: 'done', usage: {} };
  if (out instanceof Error) throw out;
  return { text: '', model: req.model, usage: {}, ...out } as GenerateTextResult;
};

vi.mock('./gateway.js', () => {
  const provider = {
    id: 'openrouter',
    generateText: vi.fn(async (req: GenerateTextRequest) => answer(req)),
    generateTextStream: vi.fn(async (req: GenerateTextRequest, _ctx: unknown, onDelta: (d: { content?: string }) => void) => {
      const r = answer(req);
      if (r.text) onDelta({ content: r.text });
      return r;
    }),
    generateImage: vi.fn(),
    listModels: vi.fn()
  };
  return {
    getProvider: () => provider,
    resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false })
  };
});

const { runChat } = await import('./chat.js');
const { spentUsageOf } = await import('./usage.js');
const { isTurnStopped, TurnStoppedError } = await import('./abort.js');

const base = {
  provider: 'openrouter' as const,
  apiKey: 'k',
  model: 'acme/strong',
  messages: [{ role: 'user' as const, content: 'Find the weather and the news' }],
  timeoutMs: 50_000
};

const tool = (execute: (args: Record<string, unknown>, signal?: AbortSignal) => Promise<{ content: string; usage?: Record<string, number> }>) => ({
  name: 'web_search',
  description: 'probe',
  parameters: { type: 'object', properties: {} },
  execute: vi.fn(execute)
});

const toolCall = (costUsd: number): Step => () => ({
  text: '',
  toolCalls: [{ id: 'c1', name: 'web_search', arguments: '{"query":"x"}' }],
  usage: { promptTokens: 1_000, completionTokens: 20, costUsd }
});

const stoppedError = async (p: Promise<unknown>): Promise<Error> => {
  try {
    await p;
  } catch (err) {
    return err as Error;
  }
  throw new Error('expected the turn to stop');
};

beforeEach(() => {
  fake.steps = [];
  fake.requests = [];
});

describe('a stopped chat turn starts nothing more and keeps only what it spent', () => {
  it('stopped while a tool runs: no further model call, the tool ran once, the spend is the first call', async () => {
    const stop = new AbortController();
    const search = tool(async (_args, signal) => {
      stop.abort(); // the person taps Stop while the search runs
      expect(signal?.aborted).toBe(true); // the tool got the turn's stop
      return { content: 'partial results' };
    });
    fake.steps = [toolCall(0.004), () => ({ text: 'Should never be asked for.', usage: { costUsd: 0.5 } })];

    const err = await stoppedError(runChat({ ...base, tools: [search], signal: stop.signal }));
    expect(isTurnStopped(err)).toBe(true);
    expect(fake.requests).toHaveLength(1);
    expect(search.execute).toHaveBeenCalledTimes(1);
    expect(spentUsageOf(err)?.providerCostUsd).toBeCloseTo(0.004, 9);
  });

  it('stopped during a buffered model call: it finishes and is billed, the round it asked for is never run', async () => {
    const stop = new AbortController();
    const search = tool(async () => ({ content: 'results' }));
    fake.steps = [
      (req) => {
        stop.abort();
        return toolCall(0.003)(req);
      }
    ];
    const err = await stoppedError(runChat({ ...base, tools: [search], signal: stop.signal }));
    expect(isTurnStopped(err)).toBe(true);
    expect(search.execute).not.toHaveBeenCalled();
    expect(fake.requests).toHaveLength(1);
    // The call that was cut still counts (it was metered before the turn ended).
    expect(spentUsageOf(err)?.providerCostUsd).toBeCloseTo(0.003, 9);
  });

  it('every provider request carries the turn’s stop (a stream in flight is cancelled; nothing new is sent)', async () => {
    const stop = new AbortController();
    fake.steps = [() => ({ text: 'Hi.', usage: { costUsd: 0.001 } })];
    await runChat({ ...base, signal: stop.signal, onDelta: () => undefined });
    expect(fake.requests[0].signal).toBe(stop.signal);
  });

  it('a meta-tool stopped mid-run still bills the nested spend it reported', async () => {
    const stop = new AbortController();
    const swarm = tool(async () => {
      stop.abort();
      return { content: 'Agent swarm failed: stopped.', usage: { promptTokens: 500, candidatesTokens: 50, totalTokens: 550, providerCostUsd: 0.02 } };
    });
    fake.steps = [toolCall(0.001)];
    const err = await stoppedError(runChat({ ...base, tools: [swarm], signal: stop.signal }));
    expect(fake.requests).toHaveLength(1);
    expect(spentUsageOf(err)?.providerCostUsd).toBeCloseTo(0.021, 9);
  });

  it('a stream the stop cut returns what streamed: it is metered from what was sent and received', async () => {
    const stop = new AbortController();
    fake.steps = [
      () => {
        stop.abort();
        // A cut stream reports no usage chunk: only the partial text came back.
        return { text: 'The weather in Lisbon is', usage: {} };
      }
    ];
    const err = await stoppedError(runChat({ ...base, signal: stop.signal, onDelta: () => undefined }));
    const spent = spentUsageOf(err);
    expect(spent?.providerCostUsd).toBeUndefined();
    expect(spent?.totalTokens).toBeGreaterThan(0);
  });

  it('a stream stopped while it was only thinking is metered from its reasoning, not released at $0', async () => {
    const stop = new AbortController();
    fake.steps = [
      () => {
        stop.abort();
        // The provider returns the streamed thinking (ai/providers/openrouter.ts): no answer text yet.
        return { text: '', reasoning: 'Weighing the tide tables against the moon phase first. '.repeat(40), usage: {} };
      }
    ];
    const err = await stoppedError(runChat({ ...base, signal: stop.signal, onDelta: () => undefined }));
    expect(isTurnStopped(err)).toBe(true);
    const spent = spentUsageOf(err);
    expect(spent?.totalTokens).toBeGreaterThan(0);
    expect(spent?.candidatesTokens).toBeGreaterThan(100);
  });

  it('a stream the stop cut before its first token: its prompt side is metered, never settled at $0', async () => {
    const stop = new AbortController();
    const longHistory = [
      { role: 'user' as const, content: 'Here is the whole contract to review. '.repeat(400) },
      { role: 'assistant' as const, content: 'Noted. What would you like checked?' },
      { role: 'user' as const, content: 'Every clause about termination, please.' }
    ];
    fake.steps = [
      () => {
        stop.abort(); // Stop pressed while the model is still thinking, before any token streamed
        return new TurnStoppedError({ cutInFlight: true });
      }
    ];
    const err = await stoppedError(runChat({ ...base, messages: longHistory, signal: stop.signal, onDelta: () => undefined }));
    expect(isTurnStopped(err)).toBe(true);
    expect(fake.requests).toHaveLength(1);
    const spent = spentUsageOf(err);
    // The vendor had the whole prompt: it is metered (chars / 4), nothing is counted as output.
    expect(spent?.promptTokens).toBeGreaterThan(3_000);
    expect(spent?.candidatesTokens).toBe(0);
  });

  it('a request the stop kept from being sent spends nothing', async () => {
    const stop = new AbortController();
    fake.steps = [
      () => {
        stop.abort();
        return new TurnStoppedError(); // the provider saw the stop before it sent anything
      }
    ];
    const err = await stoppedError(runChat({ ...base, signal: stop.signal, onDelta: () => undefined }));
    expect(isTurnStopped(err)).toBe(true);
    expect(spentUsageOf(err)).toBeUndefined();
  });

  it('a turn stopped before it started makes no call and spends nothing', async () => {
    const stop = new AbortController();
    stop.abort();
    const err = await stoppedError(runChat({ ...base, signal: stop.signal }));
    expect(err).toBeInstanceOf(TurnStoppedError);
    expect(fake.requests).toHaveLength(0);
    expect(spentUsageOf(err)).toBeUndefined();
  });

  it('JSON-tools loop (direct provider): stopped while its tool runs, no further call', async () => {
    const stop = new AbortController();
    const search = tool(async () => {
      stop.abort();
      return { content: 'results' };
    });
    fake.steps = [
      () => ({ text: '{"name":"web_search","arguments":{"query":"x"}}', usage: { promptTokens: 400, completionTokens: 20 } }),
      () => ({ text: 'Never asked for.', usage: { promptTokens: 600, completionTokens: 60 } })
    ];
    const err = await stoppedError(
      runChat({ ...base, provider: 'anthropic', model: 'direct/model', tools: [search], signal: stop.signal })
    );
    expect(isTurnStopped(err)).toBe(true);
    expect(fake.requests).toHaveLength(1);
    expect(search.execute).toHaveBeenCalledTimes(1);
    expect(spentUsageOf(err)?.promptTokens).toBe(400);
  });

  it('a turn that is never stopped runs exactly as before', async () => {
    const stop = new AbortController();
    const search = tool(async () => ({ content: 'results' }));
    fake.steps = [toolCall(0.002), () => ({ text: 'Sunny, and the news is calm.', usage: { promptTokens: 1_100, completionTokens: 30, costUsd: 0.003 } })];
    const r = await runChat({ ...base, tools: [search], signal: stop.signal });
    expect(r.text).toBe('Sunny, and the news is calm.');
    expect(search.execute).toHaveBeenCalledTimes(1);
    expect(r.usage.providerCostUsd).toBeCloseTo(0.005, 9);
  });
});
