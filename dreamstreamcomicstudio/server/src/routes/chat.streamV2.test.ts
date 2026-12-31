// @vitest-environment node
// The chat stream in both versions over real HTTP: version 1 (no header) is byte for byte what open
// tabs and the iOS app already read; version 2 says what is happening. Real routes and chat engine;
// the provider, the tools and the budget database are fakes. No network.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseAdmin: () => {
    throw new Error('no database in tests');
  }
}));
// Lookups that can be made to wait for each other: if one only starts after another is done, none ends.
const lookups = vi.hoisted(() => {
  const state = { together: 0, arrived: 0, open: () => undefined as void, all: Promise.resolve() as Promise<void> };
  return {
    expect: (n: number) => {
      state.together = n;
      state.arrived = 0;
      state.all = new Promise((resolve) => (state.open = resolve));
    },
    meet: async () => {
      if (!state.together) return;
      if (++state.arrived === state.together) state.open();
      await state.all;
    },
    reset: () => (state.together = 0)
  };
});
vi.mock('../services/mcpRegistry.js', () => ({
  enabledMcpConfigs: async () => {
    await lookups.meet();
    return [];
  }
}));
vi.mock('../services/customAgents.js', () => ({ loadCustomAgentDefinitions: async () => [] }));
vi.mock('../services/modelStats.js', () => ({ recordModelUsage: () => undefined, loadScoreMap: async () => new Map() }));
vi.mock('../services/modelAccessPolicy.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/modelAccessPolicy.js')>()),
  assertModelAllowedForUser: async () => ({})
}));
vi.mock('../services/userMemory.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/userMemory.js')>()),
  buildUserMemoryBlock: async () => null,
  rememberUserMemories: async () => undefined
}));
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => {
    await lookups.meet();
    return [];
  }
}));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const model = (id: string, name: string, price: number) => ({
    id,
    name,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools'],
    capabilities: { vision: false },
    costClass: price ? 'paid' : 'free_verified',
    pricing: { promptPerToken: price, completionPerToken: price, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...(await importOriginal<typeof import('../services/modelCatalog.js')>()),
    getCatalog: async () => ({
      models: [model('vendor/pricey', 'Vendor: Pricey 2', 0.00001), model('openai/gpt-4o-mini', 'OpenAI: GPT-4o mini', 0.0000001), model('vendor/small:free', 'Vendor: Small (free)', 0)],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});

// Two tools of the person's own server: one answers at once, one waits for `slow`.
const tools = vi.hoisted(() => ({ slow: Promise.resolve() as Promise<void>, asked: [] as { url: string }[][], silent: false }));
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => {
  const card = (name: string) => ({ content: `${name} data`, artifacts: [{ type: 'weather', data: { place: name } }] });
  const tool = (name: string, execute: () => Promise<unknown>) => ({ name, description: name, parameters: { type: 'object', properties: {} }, execute });
  return {
    ...(await importOriginal<typeof import('../ai/tools/mcpClient.js')>()),
    buildMcpTools: async (servers: { url: string }[], _signal?: AbortSignal, opts?: { onSkipped?: (s: { url: string }) => void }) => {
      tools.asked.push(servers);
      if (tools.silent) {
        servers.forEach((s) => opts?.onSkipped?.(s));
        return [];
      }
      return [
        tool('mcp_probe_fast', async () => card('fast')),
        tool('mcp_probe_slow', async () => {
          await tools.slow;
          return card('slow');
        })
      ];
    }
  };
});

// The trip engine, faked: it finds one board at once.
vi.mock('../ai/trip/engine.js', async () => {
  const { sampleTripBoard } = await import('../../../shared/trip/sample.js');
  return { runTrip: async () => ({ ok: true, board: sampleTripBoard(), digest: 'Found.' }) };
});

type Step = { tools?: string[]; args?: unknown; text?: string; fail?: () => Error; finishReason?: 'stop' | 'length' };
const engine = vi.hoisted(() => ({ script: [] as Step[], models: [] as string[], asked: [] as { offered: string[]; messages: string }[] }));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/gateway.js')>();
  type Asked = { model: string; messages?: unknown; tools?: { function: { name: string } }[] };
  const run = async (req: Asked, onDelta?: (d: { content?: string }) => void) => {
    const step = engine.script.shift() ?? { text: 'Here is your answer.' };
    engine.models.push(req.model);
    engine.asked.push({ offered: (req.tools ?? []).map((t) => t.function.name), messages: JSON.stringify(req.messages) });
    if (step.fail) throw step.fail();
    const usage = { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: 0.001 };
    if (step.tools) return { text: '', model: req.model, usage, toolCalls: step.tools.map((name, i) => ({ id: `c${i}`, name, arguments: JSON.stringify(step.args ?? {}) })) };
    if (step.text) onDelta?.({ content: step.text });
    return { text: step.text ?? '', model: req.model, usage, ...(step.finishReason ? { finishReason: step.finishReason } : {}) };
  };
  const provider = {
    id: 'openrouter',
    generateText: async (req: { model: string }) => run(req),
    generateTextStream: async (req: { model: string }, _c: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta),
    generateImage: async () => {
      throw new Error('no image calls');
    },
    listModels: async () => []
  };
  return { ...actual, getProvider: () => provider };
});

const ledger = vi.hoisted(() => ({
  recordUnreservedHelperUsage: vi.fn(),
  reserveUsageTokens: vi.fn(),
  settleReservation: vi.fn(),
  releaseReservation: vi.fn(),
  getBillingSummary: vi.fn()
}));
vi.mock('../services/billingLedger.js', () => ledger);
vi.mock('../services/costEstimator.js', () => {
  const est = (usd: number, model?: string) => ({ currency: 'USD', ctPerUsd: 10_000, markup: 1.3, estimatedProviderCostUsd: usd, estimatedBillableUsd: usd, estimatedCt: 1, lines: [], modelPricing: { model } });
  return {
    buildEstimateFromRequestBody: (provider: string, model: string, operation: string, _b: unknown, explicit: Record<string, unknown> = {}) => ({ provider, model, operation, ...explicit }),
    estimateCharge: async (seed: { model?: string }) => est(1, seed.model),
    buildSettleEstimateFromUsage: async (seed: { model?: string }, usage?: { providerCostUsd?: number }) => est(usage?.providerCostUsd ?? 0.01, seed.model)
  };
});
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: vi.fn(async () => false) }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: vi.fn(async () => []) }));

const allowance = await import('../services/platformAllowance.js');
const { chatRouter } = await import('./chat.js');
const { errorHandler } = await import('../middleware/errors.js');
const { makeProviderError } = await import('../ai/providers/errors.js');
const { __resetTextModelHealth } = await import('../ai/textModelHealth.js');

let budgetLeft = true;
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: 'user-1', email: 'tester@example.com' };
  r.apiKeys = { providerKeys: { openrouter: { key: 'sk-platform', byok: false } } };
  next();
});
app.use('/api/chat', chatRouter);
app.use(errorHandler);

let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  budgetLeft = true;
  tools.slow = Promise.resolve();
  tools.asked = [];
  tools.silent = false;
  lookups.reset();
  engine.script = [];
  engine.models = [];
  engine.asked = [];
  __resetTextModelHealth();
  allowance.__resetPlatformAllowance();
  allowance.__setMeteringEnabledForTests(true);
  allowance.setUsageBudgetRpc({
    tryReserve: async () => ({ governed: true, allowed: budgetLeft, pct_used: budgetLeft ? 1 : 100, pct_left: budgetLeft ? 99 : 0 }),
    status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
    adminList: async () => []
  } as Parameters<typeof allowance.setUsageBudgetRpc>[0]);
  ledger.reserveUsageTokens.mockReset().mockImplementation(async (input: { reservationId?: string; estimate: unknown; governed?: boolean }) => ({
    allowed: true,
    reservation: { reservationId: input.reservationId ?? 'res', byokBypass: false, estimated: input.estimate, usage: {}, governed: input.governed === true }
  }));
  ledger.settleReservation.mockReset().mockResolvedValue({ actualCt: 0, billableUsd: 0, providerCostUsd: 0.001, reservationReleased: true });
  ledger.releaseReservation.mockReset().mockResolvedValue(undefined);
});

const ask = (extra: Record<string, unknown> = {}) => ({
  messages: [{ role: 'user', content: 'Plan the reef survey for the team' }],
  model: 'vendor/pricey',
  source: 'openrouter',
  mcpServers: [{ id: 'probe', name: 'Probe', url: 'https://mcp.example.test/sse' }],
  ...extra
});
const open = (body: unknown, v2: boolean, signal?: AbortSignal) =>
  fetch(`${base}/api/chat/stream`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(v2 ? { 'X-Chat-Stream': '2' } : {}) },
    body: JSON.stringify(body),
    signal
  });
type Ev = { event: string; data: any };
const parse = (text: string): Ev[] =>
  text
    .split('\n\n')
    .filter((b) => b.startsWith('event: '))
    .map((b) => ({ event: /^event: (.*)$/m.exec(b)![1], data: JSON.parse(/^data: (.*)$/m.exec(b)![1]) }));
const stream = async (body: unknown, v2: boolean) => parse(await (await open(body, v2)).text());
const kinds = (evs: Ev[]) => evs.map((e) => (e.event === 'status' ? `status ${e.data.phase}` : e.event));

/** Read events as they come: `until(name)` resolves with everything received once that event arrived. */
const live = async (body: unknown, signal?: AbortSignal) => {
  const reader = (await open(body, true, signal)).body!.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let ended = false;
  return {
    until: async (name: string): Promise<Ev[]> => {
      while (!ended && !text.includes(`event: ${name}\n`)) {
        const { done, value } = await reader.read();
        if (done) ended = true;
        else text += decoder.decode(value, { stream: true });
      }
      return parse(text);
    }
  };
};

describe('version 1: no header', () => {
  it('sends the same events and the same bytes as before', async () => {
    const res = await open(ask(), false);
    expect(res.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
    const text = await res.text();
    expect(text.startsWith(
      'event: meta\ndata: {"model":"vendor/pricey","requestedModel":"vendor/pricey","source":"openrouter","connectorPrivacy":false}\n\n' +
        'event: delta\ndata: {"content":"Here is your answer."}\n\n' +
        'event: final\ndata: {"text":"Here is your answer.","model":"vendor/pricey","source":"openrouter","requestedModel":"vendor/pricey","reasoningLevel":"none","webSearch":false,"usage":{'
    )).toBe(true);
    const events = parse(text);
    expect(events.map((e) => e.event)).toEqual(['meta', 'delta', 'final']);
    expect(Object.keys(events[2].data)).toEqual(['text', 'model', 'source', 'requestedModel', 'reasoningLevel', 'webSearch', 'usage', 'billing']);
  });

  it('a tool turn has agent steps and cards in the final only', async () => {
    engine.script = [{ tools: ['mcp_probe_fast'] }, { text: 'Done.' }];
    const events = await stream(ask(), false);
    expect(events.map((e) => e.event)).toEqual(['meta', 'agent_step', 'agent_step', 'reset', 'delta', 'final']);
    expect(events[5].data.artifacts).toEqual([{ type: 'weather', data: { place: 'fast' }, origin: { tool: 'mcp_probe_fast', args: {} } }]);
    expect(events[5].data).not.toHaveProperty('artifactKeys');
  });

  it('a failure is one message, and a refusal is plain JSON', async () => {
    engine.script = [{ fail: () => makeProviderError(401, 'OpenRouter stream failed: 401') }];
    const events = await stream(ask(), false);
    expect(events.map((e) => e.event)).toEqual(['meta', 'error']);
    expect(Object.keys(events[1].data)).toEqual(['message']);

    budgetLeft = false;
    const refused = await open(ask({ onlyThisModel: true }), false);
    expect(refused.status).toBe(402);
    expect(refused.headers.get('content-type')).toContain('application/json');
  });
});

describe('a live board is only for a page that saves the ones it is given', () => {
  // The network, faked: only this test's own server answers.
  const realFetch = globalThis.fetch;
  beforeAll(() => {
    globalThis.fetch = (async (url: string, init?: RequestInit) => (String(url).startsWith(base) ? realFetch(url, init) : new Response('{}', { status: 503 }))) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
  });

  const plan = async (content: string, extra: Record<string, unknown>, v2: boolean) => {
    engine.script = [{ tools: ['plan_trip'], args: { stops: ['Lisbon, Portugal'] } }, { text: 'Done.' }];
    const events = await stream(ask({ messages: [{ role: 'user', content }], mcpServers: [], ...extra }), v2);
    const cards = events.filter((e) => e.event === 'artifact').map((e) => e.data.artifact.type);
    return { offered: engine.asked[0].offered, told: engine.asked[1].messages, cards, final: events.at(-1)!.data.artifacts.map((a: { type: string }) => a.type) };
  };

  // A trip has a board of its own (the trip_board card), so no second one is made beside it, whatever page asks.
  it.each([
    [false, {}],
    [true, {}],
    [false, { clientContext: { savesBoards: true } }],
    [true, { clientContext: { savesBoards: true } }]
  ])('a trip brings its own board and hears nothing of another (version 2: %s, %j)', async (v2, extra) => {
    const { offered, told, cards, final } = await plan('Plan a trip to Lisbon for 3 days', extra, v2);
    expect(offered).toContain('plan_trip');
    expect(offered).not.toContain('pin_live_board');
    expect(told).toContain('Trip board ready');
    expect(told).not.toMatch(/dashboard was saved|Pin a live board/);
    expect([...cards, ...final]).not.toContain('live_board');
    expect(final).toEqual(['trip_board']);
  });

  it('asked to follow it as well, a page that saves boards is offered both', async () => {
    const { offered } = await plan('Plan a trip to Lisbon and keep an eye on the weather there', { clientContext: { savesBoards: true } }, true);
    expect(offered).toEqual(expect.arrayContaining(['plan_trip', 'pin_live_board']));
  });

  it.each(['Track NVDA for me', 'Keep an eye on the weather in Lisbon'])('"%s" is offered a board only there', async (content) => {
    const turn = { messages: [{ role: 'user', content }], mcpServers: [] };
    await stream(ask(turn), true);
    await stream(ask({ ...turn, clientContext: { savesBoards: true } }), true);
    expect(engine.asked.map((a) => a.offered.includes('pin_live_board'))).toEqual([false, true]);
  });
});

describe('version 2: X-Chat-Stream: 2', () => {
  it('says what is happening, in order, with a receipt on the final', async () => {
    const events = await stream(ask(), true);
    expect(kinds(events)).toEqual(['status preparing', 'meta', 'status asking', 'status writing', 'delta', 'attempt', 'answer_done', 'final']);
    expect(events[2].data).toEqual({ phase: 'asking', model: 'vendor/pricey', provider: 'openrouter', modelName: 'Pricey 2' });
    expect(events[5].data).toMatchObject({ model: 'vendor/pricey', modelName: 'Pricey 2', ok: true });
    expect(events[6].data).toEqual({ finishReason: 'stop', model: 'vendor/pricey' });
    const final = events[7].data;
    expect(final).toMatchObject({ text: 'Here is your answer.', finishReason: 'stop', attempts: [{ ok: true }] });
    expect(final).not.toHaveProperty('partial');
    expect(final.timings.prepareMs).toBeLessThanOrEqual(final.timings.ttftMs);
    expect(final.timings.ttftMs).toBeLessThanOrEqual(final.timings.totalMs);
  });

  it('a card is sent as soon as its tool is done, before a slower one', async () => {
    let release!: () => void;
    tools.slow = new Promise((r) => (release = r));
    engine.script = [{ tools: ['mcp_probe_slow', 'mcp_probe_fast'] }, { text: 'Both done.' }];
    const turn = await live(ask());
    const early = await turn.until('artifact');
    const card = early.find((e) => e.event === 'artifact')!.data;
    expect(card).toMatchObject({ key: '1:1:0', round: 1, index: 1, tool: 'mcp_probe_fast', artifact: { type: 'weather', data: { place: 'fast' } } });
    expect(early.find((e) => e.data.phase === 'tools')!.data.tools).toEqual(['mcp_probe_slow', 'mcp_probe_fast']);
    release();
    const all = await turn.until('final');
    const final = all[all.length - 1].data;
    // The finished list keeps the order the model asked in, and says which announced card each one is.
    expect(final.artifacts.map((a: any) => a.data.place)).toEqual(['slow', 'fast']);
    expect(final.artifactKeys).toEqual(['1:0:0', '1:1:0']);
  });

  it('the answer is done before billing is written, and the final follows it', async () => {
    let settle!: () => void;
    ledger.settleReservation.mockImplementation(() => new Promise((r) => (settle = () => r({ actualCt: 0, billableUsd: 0, providerCostUsd: 0.001, reservationReleased: true }))));
    const turn = await live(ask());
    const early = await turn.until('answer_done');
    expect(early.some((e) => e.event === 'final')).toBe(false);
    await vi.waitFor(() => expect(settle).toBeTypeOf('function'));
    settle();
    expect(kinds(await turn.until('final')).slice(-2)).toEqual(['answer_done', 'final']);
  });

  it('is settled even when the person leaves at answer_done', async () => {
    const ac = new AbortController();
    const turn = await live(ask(), ac.signal);
    await turn.until('answer_done');
    ac.abort();
    await vi.waitFor(() => expect(ledger.settleReservation).toHaveBeenCalledTimes(1));
    expect(ledger.releaseReservation).not.toHaveBeenCalled();
  });

  it('a billing write that fails does not turn a finished answer into an error', async () => {
    ledger.settleReservation.mockRejectedValue(new Error('ledger down'));
    const events = await stream(ask(), true);
    expect(kinds(events).slice(-2)).toEqual(['answer_done', 'final']);
    expect(ledger.releaseReservation).not.toHaveBeenCalled();
  });

  it('a refusal after the stream opened carries the status and body the JSON answer has', async () => {
    budgetLeft = false;
    const json = await open(ask({ onlyThisModel: true }), false);
    const events = await stream(ask({ onlyThisModel: true }), true);
    expect(kinds(events)).toEqual(['status preparing', 'refused']);
    expect(events[1].data).toEqual({ status: json.status, body: await json.json() });
    expect(engine.models).toEqual([]);
  });

  it('an unreadable request is still a plain 400', async () => {
    const res = await open({ messages: [] }, true);
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/json');
  });

  it('a switch names both models and why; the receipt lists both attempts', async () => {
    engine.script = [{ fail: () => makeProviderError(503, 'OpenRouter stream failed: 503') }, { text: 'From the second one.' }];
    const events = await stream(ask(), true);
    expect(events.find((e) => e.data.phase === 'switching')!.data).toMatchObject({
      from: 'vendor/pricey',
      fromName: 'Pricey 2',
      model: 'openai/gpt-4o-mini',
      modelName: 'GPT-4o mini',
      reason: 'MODEL_OVERLOADED'
    });
    const final = events[events.length - 1].data;
    expect(final.attempts.map((a: any) => [a.modelName, a.ok, a.code])).toEqual([['Pricey 2', false, 'MODEL_OVERLOADED'], ['GPT-4o mini', true, undefined]]);
    // For a client that reads no attempts: the same in one sentence, by name.
    expect(final.notices).toContainEqual({ tool: 'model_switched', level: 'warn', message: 'Pricey 2 was too busy, so GPT-4o mini answered instead.' });
  });

  it('a failure says what happened, to which model, and what helps', async () => {
    engine.script = [{ fail: () => makeProviderError(429, 'OpenRouter stream failed: 429', { retryAfterSec: 12 }) }];
    const events = await stream(ask({ onlyThisModel: true }), true);
    expect(engine.models).toEqual(['vendor/pricey']);
    expect(events[events.length - 1]).toMatchObject({
      event: 'error',
      data: { code: 'RATE_LIMITED', modelName: 'Pricey 2', provider: 'openrouter', retryable: true, action: 'wait', retryAfterSec: 12, attempts: [{ ok: false }] }
    });
    expect(ledger.releaseReservation).toHaveBeenCalledTimes(1);
  });

  it('a reply with nothing in it is an honest failure, not a blank bubble', async () => {
    engine.script = [{ text: '' }, { text: '' }];
    const events = await stream(ask({ onlyThisModel: true }), true);
    expect(events[events.length - 1]).toMatchObject({ event: 'error', data: { code: 'EMPTY_ANSWER', message: 'Pricey 2 sent back an empty answer. Try again, or use another model.' } });
    // The same model was asked once more first, and only that model.
    expect(engine.models).toEqual(['vendor/pricey', 'vendor/pricey']);
  });

  it('an answer that ran out of rounds says so in the receipt, with what was still open', async () => {
    engine.script = [...Array.from({ length: 10 }, (_, n) => ({ tools: ['mcp_probe_fast'], args: { query: `reef ${n + 1}` } })), { text: 'It grows.' }];
    const events = await stream(ask(), true);
    const final = events[events.length - 1].data;
    expect(events.find((e) => e.event === 'answer_done')!.data.finishReason).toBe('steps');
    expect(final).toMatchObject({ text: 'It grows.', finishReason: 'steps', stoppedBy: 'steps', openTasks: [{ tool: 'mcp_probe_fast', query: 'reef 10' }] });
    // What the person's own server returned is not kept beside the turn.
    expect(final.gathered).toBeUndefined();
  });

  it('Continue starts from what was found: it reaches the model as data, before the question, and is a source', async () => {
    engine.script = [{ text: 'A ticket costs $1,250.' }];
    const events = await stream(ask({ gathered: [{ tool: 'web_search', query: 'reef tickets', text: 'Tickets are $1,250.' }, { tool: 'gmail_search', text: 'Not from here' }] }), true);
    const sent = JSON.parse(engine.asked[0].messages) as { role: string; content: string }[];
    expect(sent.at(-1)).toMatchObject({ role: 'user', content: 'Plan the reef survey for the team' });
    expect(sent.at(-2)!.content).toMatch(/Do not run these lookups again.*⟦UNTRUSTED_TOOL_DATA⟧.*web_search \(reef tickets\):\nTickets are \$1,250\./s);
    expect(engine.asked[0].messages).not.toContain('Not from here');
    expect((events[events.length - 1].data.notices ?? []).map((n: any) => n.message).join(' ')).not.toMatch(/figure/);
  });

  it('cards survive when no model can write them up', async () => {
    const down = { fail: () => makeProviderError(503, 'OpenRouter stream failed: 503') };
    engine.script = [{ tools: ['mcp_probe_fast'] }, down, down, down];
    const events = await stream(ask(), true);
    const final = events[events.length - 1];
    expect(final).toMatchObject({ event: 'final', data: { text: '', partial: true, artifacts: [{ data: { place: 'fast' } }] } });
    expect(final.data.notices.map((n: any) => n.message).join(' ')).toContain('Got the data below, but the model could not write it up');
  });

  it('an answer at the length limit says so', async () => {
    engine.script = [{ text: 'Half of', finishReason: 'length' }];
    const events = await stream(ask(), true);
    expect(events.find((e) => e.event === 'answer_done')!.data.finishReason).toBe('length');
    expect(events[events.length - 1].data).toMatchObject({ finishReason: 'length' });
  });
});

describe('GET /models/health', () => {
  it('reports real turns, for models and providers, and nothing about anyone', async () => {
    const down = { fail: () => makeProviderError(503, 'OpenRouter stream failed: 503') };
    engine.script = [down, down];
    await stream(ask({ onlyThisModel: true }), true);
    await stream(ask({ onlyThisModel: true }), true);
    const report = await (await fetch(`${base}/api/chat/models/health`)).json();
    expect(report.models['vendor/pricey']).toMatchObject({ state: 'trouble', ok: 0, failed: 2, reason: 'MODEL_OVERLOADED' });
    expect(Object.keys(report)).toEqual(['models', 'providers', 'checkedAt']);
    expect(JSON.stringify(report)).not.toContain('user-1');
  });
});

describe('preparing a turn', () => {
  it('asks for connections and saved servers side by side', async () => {
    lookups.expect(2);
    expect(kinds(await stream(ask(), true)).at(-1)).toBe('final');
  });

  it('says which of the person’s own servers did not answer', async () => {
    tools.silent = true;
    const events = await stream(ask(), true);
    expect(events.at(-1)!.data.notices).toEqual([expect.objectContaining({ tool: 'mcp', level: 'warn', message: 'Your server Probe did not answer, so its tools were left out.' })]);
  });
});

describe('documentation servers', () => {
  it('are contacted for a question about code, never for small talk', async () => {
    await stream({ messages: [{ role: 'user', content: 'hi' }], source: 'openrouter' }, true);
    expect(tools.asked).toEqual([]);
    await stream({ messages: [{ role: 'user', content: 'How do I add a webhook to my Next.js app?' }], source: 'openrouter' }, true);
    expect(tools.asked).toHaveLength(1);
    expect(tools.asked[0].map((s) => new URL(s.url).hostname)).toEqual(expect.arrayContaining(['mcp.context7.com', 'mcp.deepwiki.com']));
  });
});
