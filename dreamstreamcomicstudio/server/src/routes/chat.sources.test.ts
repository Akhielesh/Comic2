// @vitest-environment node
// A chat turn is answered by a source that works. A pick that cannot answer (no key, turned off, not made for chat,
// blind to a picture, no paid room on the shared key) hands the turn to one that can, on the same purse, and the reply
// says so once. A Settings lock and "only this model" are kept. An older client is served as before.
// The real chat route, engine and usage enforcer; only the services behind the gateway are scripted. No network.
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
vi.mock('../services/mcpRegistry.js', () => ({ enabledMcpConfigs: async () => [] }));
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/tools/mcpClient.js')>()),
  buildMcpTools: async () => []
}));
vi.mock('../services/customAgents.js', () => ({ loadCustomAgentDefinitions: async () => [] }));
vi.mock('../services/modelStats.js', () => ({ recordModelUsage: () => undefined }));
vi.mock('../services/modelAccessPolicy.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/modelAccessPolicy.js')>()),
  assertModelAllowedForUser: async () => ({})
}));
vi.mock('../services/userMemory.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/userMemory.js')>()),
  buildUserMemoryBlock: async () => null,
  rememberUserMemories: async () => undefined
}));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
const account = vi.hoisted(() => ({ connections: [] as unknown[] }));
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => account.connections
}));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const model = (id: string, name: string, over: Record<string, unknown> = {}) => {
    const free = id.endsWith(':free');
    return {
      id,
      name,
      supportsImageOutput: false,
      outputModalities: ['text'],
      inputModalities: ['text'],
      supportedParameters: ['tools', 'temperature'],
      costClass: free ? 'free_verified' : 'paid',
      pricing: free
        ? { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0, requestFlat: 0 }
        : { promptPerToken: 0.000001, completionPerToken: 0.000005, imagePerImage: 0, requestFlat: 0 },
      capabilities: { kind: 'chat', chat: true, vision: false },
      ...over
    };
  };
  const sees = { inputModalities: ['text', 'image'], capabilities: { kind: 'chat', chat: true, vision: true } };
  return {
    ...actual,
    getCatalog: async () => ({
      models: [
        model('vendor/blind', 'Blind One'),
        model('google/gemini-2.5-flash', 'Gemini 2.5 Flash', sees),
        model('openai/gpt-4o-mini', 'GPT-4o-mini', sees),
        model('anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5', sees),
        model('meta-llama/llama-guard-4-12b', 'Llama Guard 4', { capabilities: { kind: 'safety', chat: false, vision: false } }),
        model('qwen/qwen3-32b:free', 'Qwen3 32B (free)')
      ],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});

type Req = { model: string; models?: string[]; freeOnly?: boolean; fallbackModel?: string; dataCollection?: string; messages: { role: string; content: unknown }[]; tools?: unknown[] };
type Step = { throws?: () => unknown; costUsd?: number; text?: string; toolCalls?: { id: string; name: string; arguments: string }[] };
const gate = vi.hoisted(() => ({ calls: [] as { provider: string; key: string; req: Req }[], scripts: {} as Record<string, Step[]> }));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/gateway.js')>();
  const service = (id: string) => {
    const run = async (req: Req, ctx: { apiKey: string }, onDelta?: (d: { content?: string }) => void) => {
      const system = String(req.messages[0]?.role === 'system' ? req.messages[0].content : '');
      const helper = system.includes('long-term memory');
      if (!helper) gate.calls.push({ provider: id, key: ctx.apiKey, req: { ...req, messages: [...req.messages] } });
      const step = helper ? undefined : gate.scripts[id]?.shift();
      if (step?.throws) throw step.throws();
      const text = step?.toolCalls ? '' : step?.text ?? 'Here is your answer.';
      if (text) onDelta?.({ content: text });
      const usage = { promptTokens: 10, completionTokens: 10, totalTokens: 20, ...(id === 'openrouter' ? { costUsd: step?.costUsd ?? (/:free$/.test(req.model) ? 0 : 0.002) } : {}) };
      return { text, model: req.model, usage, ...(step?.toolCalls ? { toolCalls: step.toolCalls } : {}) };
    };
    return { id, generateText: run, generateTextStream: run, generateImage: vi.fn(), listModels: async () => [] };
  };
  return {
    ...actual,
    getProvider: (id: string) => service(id),
    resolveProviderContext: (key: string) => ({ apiKey: key, byok: key.startsWith('own-') })
  };
});

const ledger = vi.hoisted(() => ({ reserveUsageTokens: vi.fn(), settleReservation: vi.fn(), releaseReservation: vi.fn(), getBillingSummary: vi.fn() }));
vi.mock('../services/billingLedger.js', () => ledger);
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: vi.fn(async () => false) }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: vi.fn(async () => []) }));

const allowance = await import('../services/platformAllowance.js');
const { chatRouter, prepareChat } = await import('./chat.js');
const { errorHandler } = await import('../middleware/errors.js');
const { makeProviderError } = await import('../ai/providers/errors.js');
const { __resetSharedKeyCircuit, isSharedKeyCapped, markSharedKeyCapped } = await import('../ai/providerCircuit.js');
const { __resetTextModelHealth } = await import('../ai/textModelHealth.js');
const { CHAT_STREAM_HEADER, CHAT_STREAM_V2 } = await import('../../../shared/chatStream.js');

type Settled = { operation?: string; model?: string; provider?: string; actual: { estimatedProviderCostUsd: number } };
/** The turn's own settlement; the memory helper that follows it is metered apart. */
const settled = () => ledger.settleReservation.mock.calls.map(([input]) => input as Settled).filter((e) => e.operation === 'chat.completion');
/** What Auto asks for a short knowledge question. */
const AUTO = 'openrouter:google/gemini-2.5-flash';

allowance.setUsageBudgetRpc({
  tryReserve: async () => ({ governed: true, allowed: true, pct_used: 1, pct_left: 99 }),
  status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
  adminList: async () => []
});

const ours = (key: string) => ({ key, byok: false });
const own = (key: string) => ({ key: `own-${key}`, byok: true });
let keys: Record<string, { key: string | null; byok: boolean }> = {};

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: String(req.header('x-test-user') || 'user-1'), email: 'tester@example.com' };
  r.apiKeys = { providerKeys: keys };
  next();
});
app.use('/api/chat', chatRouter);
app.use(errorHandler);

let server: Server;
let base = '';
beforeAll(async () => {
  allowance.__setMeteringEnabledForTests(true);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  keys = { openrouter: ours('gateway-key') };
  gate.calls = [];
  gate.scripts = {};
  account.connections = [];
  __resetSharedKeyCircuit();
  __resetTextModelHealth();
  ledger.reserveUsageTokens.mockReset().mockImplementation(async (input: { reservationId?: string; estimate: unknown; governed?: boolean; byok?: boolean }) => ({
    allowed: true,
    reservation: { reservationId: input.reservationId ?? 'res-1', byokBypass: !!input.byok, estimated: input.estimate, usage: {}, governed: input.governed === true, walletSkipped: true }
  }));
  ledger.settleReservation.mockReset().mockImplementation(async (input: Settled) => ({
    actualCt: 0,
    billableUsd: 0,
    providerCostUsd: input.actual.estimatedProviderCostUsd,
    reservationReleased: true
  }));
  ledger.releaseReservation.mockReset().mockResolvedValue(undefined);
});

type Answer = {
  text?: string;
  model?: string;
  source?: string;
  notices?: { tool?: string; message: string; fix?: string }[];
  error?: { message: string; code: string; details?: { source?: string; locked?: boolean } };
};
let seq = 0;
const ask = async (body: Record<string, unknown>, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': `user-${(seq += 1)}`, ...headers },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Explain how tides work in detail' }], ...body })
  });
  const json = (await res.json()) as Answer;
  return { status: res.status, json, moved: (json.notices || []).filter((n) => n.tool === 'chat_source') };
};
const asked = () => gate.calls.map((c) => `${c.provider}:${c.req.model}`);

const PICTURE = { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } };
const withPicture = [{ role: 'user', content: [{ type: 'text', text: 'What is in this picture?' }, PICTURE] }];
const pictureEarlier = [
  { role: 'user', content: [{ type: 'text', text: 'What is in this picture?' }, PICTURE] },
  { role: 'assistant', content: 'A red boat on a lake.' },
  { role: 'user', content: 'Now write a two-line poem about autumn' }
];
const capped = () => makeProviderError(402, 'OpenRouter chat failed: 402 Insufficient credits', { byok: false });

vi.setConfig({ testTimeout: 20_000 });

describe('Auto is Auto', () => {
  it('an app-wide model and source left in the headers do not pin the turn', async () => {
    keys.openai = ours('second');
    const headers = { 'X-Text-Model': 'gpt-4o', 'X-Text-Source': 'openai' };
    const r = await ask({ routing: 'auto' }, headers);
    expect(r.status).toBe(200);
    expect(asked()).toEqual([AUTO]);
    expect(r.moved).toHaveLength(0);
    // A client that does not say how it routes is served by the older rule.
    gate.calls = [];
    await ask({}, headers);
    expect(gate.calls[0]).toMatchObject({ provider: 'openai', req: { model: 'gpt-4o' } });
  });
});

describe('a source that cannot answer', () => {
  it('hands over to one that can, with the same model where it is sold, and says so once', async () => {
    keys.openai = { key: null, byok: false };
    const r = await ask({ routing: 'pinned', source: 'openai', model: 'gpt-4o-mini' });
    expect(r.status).toBe(200);
    expect(asked()).toEqual(['openrouter:openai/gpt-4o-mini']);
    expect(r.json).toMatchObject({ source: 'openrouter' });
    expect(r.moved).toHaveLength(1);
    expect(r.moved[0].message).toBe('There is no OpenAI key to use here, so GPT-4o-mini answered through OpenRouter on your DreamStream usage.');
    expect(r.moved[0].fix).toContain('Settings');
  });

  it('a model nobody else sells: Auto answers', async () => {
    keys.openai = { key: null, byok: false };
    const r = await ask({ routing: 'pinned', source: 'openai', model: 'a-model-only-they-have' });
    expect(asked()).toEqual([AUTO]);
    expect(r.moved).toHaveLength(1);
  });

  it('an older client still hears which key is missing', async () => {
    keys.openai = { key: null, byok: false };
    const r = await ask({ source: 'openai', model: 'gpt-4o-mini' });
    expect(r).toMatchObject({ status: 503, json: { error: { code: 'MISSING_CHAT_API_KEY' } } });
    expect(gate.calls).toHaveLength(0);
  });

  it('a Settings lock is kept: nothing is sent elsewhere, and the way out is named', async () => {
    const r = await ask({ routing: 'auto', lockedSource: 'openai' });
    expect(r.status).toBe(503);
    expect(r.json.error).toMatchObject({ code: 'MISSING_CHAT_API_KEY', details: { source: 'openai', locked: true } });
    expect(r.json.error?.message).toContain('Auto');
    expect(gate.calls).toHaveLength(0);
  });

  it('a recipe moves to the service that can run it, except from a lock', async () => {
    keys.gemini = ours('g');
    const req = (body: Record<string, unknown>) => ({
      body: { messages: [{ role: 'user', content: 'Plan my week' }], ...body },
      header: () => undefined,
      headers: {},
      apiKeys: { providerKeys: keys },
      user: { id: 'user-r' }
    });
    const moved = await prepareChat(req({ routing: 'auto', source: 'gemini' }), { openrouterOnly: true });
    expect(moved).toMatchObject({ prepared: { resolved: { provider: 'openrouter' }, moves: [{ reason: 'gateway', source: 'gemini' }] } });
    const kept = await prepareChat(req({ routing: 'auto', lockedSource: 'gemini' }), { openrouterOnly: true });
    expect(kept).toMatchObject({ prepared: { resolved: { provider: 'gemini' } } });
  });
});

describe('a message the picked model cannot take', () => {
  it('a model that is not made for chat: another one answers', async () => {
    const r = await ask({ routing: 'pinned', model: 'meta-llama/llama-guard-4-12b' });
    expect(r.status).toBe(200);
    expect(asked()).toEqual([AUTO]);
    expect(r.moved[0].message).toBe('Llama Guard 4 is not made for chatting, so Gemini 2.5 Flash answered instead.');
  });

  it('a new picture goes to a model that sees it; "only this model" is told instead', async () => {
    const r = await ask({ routing: 'pinned', model: 'vendor/blind', messages: withPicture });
    expect(asked()).toEqual(['openrouter:anthropic/claude-sonnet-4.5']);
    expect(r.moved[0].message).toContain('Blind One cannot see pictures');
    gate.calls = [];
    const strict = await ask({ routing: 'pinned', model: 'vendor/blind', onlyThisModel: true, messages: withPicture });
    expect(strict).toMatchObject({ status: 400, json: { error: { code: 'MODEL_NO_VISION' } } });
    expect(gate.calls).toHaveLength(0);
  });

  it('a picture from earlier does not take the model away: it is told that one was there', async () => {
    const r = await ask({ routing: 'pinned', model: 'vendor/blind', messages: pictureEarlier });
    expect(asked()).toEqual(['openrouter:vendor/blind']);
    const sent = JSON.stringify(gate.calls[0].req.messages);
    expect(sent).not.toContain('image_url');
    expect(sent).toContain('A picture was sent here earlier');
    expect(r.moved[0].message).toContain('without the one sent earlier');
  });

  it('a picked free model stays with free ones: no paid model is asked', async () => {
    const r = await ask({ routing: 'pinned', model: 'qwen/qwen3-32b:free', messages: withPicture });
    expect(r).toMatchObject({ status: 400, json: { error: { code: 'NO_FREE_VISION_MODEL' } } });
    expect(gate.calls).toHaveLength(0);
  });

  it('a direct service without eyes: the next source on the same purse sees it', async () => {
    keys = { deepseek: ours('d'), gemini: ours('g') };
    const r = await ask({ routing: 'pinned', source: 'deepseek', model: 'deepseek-chat', messages: withPicture });
    expect(r.status).toBe(200);
    expect(gate.calls[0].provider).toBe('gemini');
    expect(r.moved).toHaveLength(1);
  });
});

describe('the shared key has no paid room', () => {
  it('a picked paid model is answered by a free one while that lasts, at $0', async () => {
    markSharedKeyCapped();
    const r = await ask({ routing: 'pinned', model: 'vendor/blind' });
    expect(asked()).toEqual(['openrouter:qwen/qwen3-32b:free']);
    expect(r.moved[0].message).toContain('Blind One is not available on DreamStream');
    expect(settled().at(-1)?.actual.estimatedProviderCostUsd).toBe(0);
  });

  it('found out on the first call: the same turn goes on, on free models, on its own hold', async () => {
    gate.scripts.openrouter = [{ throws: capped }];
    const r = await ask({ routing: 'auto' });
    expect(r.status).toBe(200);
    expect(asked()).toEqual([AUTO, 'openrouter:qwen/qwen3-32b:free']);
    // Its free tools stay, and nothing paid may follow.
    expect(gate.calls[1].req).toMatchObject({ freeOnly: true });
    expect(gate.calls[1].req.tools?.length).toBeGreaterThan(0);
    expect(gate.calls[1].req.fallbackModel).toBeUndefined();
    expect(r.moved[0].message).toContain('a free model, answered');
    expect(ledger.reserveUsageTokens.mock.calls.filter(([i]) => (i as { operation?: string }).operation === 'chat.completion')).toHaveLength(1);
    expect(settled()).toHaveLength(1);
    expect(settled()[0].actual.estimatedProviderCostUsd).toBe(0);
  });

  it('found out after something was already spent: a free model finishes the turn', async () => {
    const spentFirst: Step[] = [{ text: '' }, { toolCalls: [{ id: 'c1', name: 'open_toolbox', arguments: '{"names":["convert_currency"]}' }] }];
    for (const first of spentFirst) {
      gate.calls = [];
      __resetSharedKeyCircuit();
      ledger.settleReservation.mockClear();
      gate.scripts.openrouter = [first, { throws: capped }];
      const r = await ask({ routing: 'auto' });
      expect(r.status).toBe(200);
      expect(r.json.text).toBe('Here is your answer.');
      expect(asked().at(-1)).toBe('openrouter:qwen/qwen3-32b:free');
      expect(r.moved[0].message).toContain('a free model, answered');
      // What the first call cost is still settled, once.
      expect(settled()).toHaveLength(1);
      expect(settled()[0].actual.estimatedProviderCostUsd).toBeCloseTo(0.002, 6);
    }
  });

  it('a chat that holds connected content is never moved to a free model', async () => {
    gate.scripts.openrouter = [{ throws: capped }];
    const r = await ask({
      routing: 'auto',
      messages: [
        { role: 'user', content: 'What is on my calendar?' },
        { role: 'assistant', content: 'Lunch at noon.', connectorData: true },
        { role: 'user', content: 'Move it to one, please, and explain why that works better' }
      ]
    });
    expect(r.status).toBe(503);
    expect(asked().every((a) => !a.endsWith(':free'))).toBe(true);
  });
});

describe('a service that is down', () => {
  const unreachable = { throws: () => new TypeError('fetch failed') };

  it('another service on the same purse answers, and its real cost is settled under its own name', async () => {
    keys.gemini = ours('g');
    gate.scripts.openrouter = [unreachable];
    const r = await ask({ routing: 'auto' });
    expect(r.status).toBe(200);
    expect(gate.calls.map((c) => c.provider)).toEqual(['openrouter', 'gemini']);
    expect(gate.calls[1].req.tools).toBeUndefined();
    expect(r.json.source).toBe('gemini');
    expect(r.moved[0].message).toMatch(/^OpenRouter did not answer, so .* answered through Google/);
    expect(settled()).toHaveLength(1);
    expect(settled()[0].provider).toBe('gemini');
    expect(settled()[0].actual.estimatedProviderCostUsd).toBeGreaterThan(0);
  });

  it('never the person’s own key for a turn on DreamStream’s, nor the other way round', async () => {
    keys.gemini = own('g');
    gate.scripts.openrouter = [unreachable, unreachable, unreachable];
    expect((await ask({ routing: 'auto' })).status).toBeGreaterThanOrEqual(400);
    expect(gate.calls.every((c) => c.provider === 'openrouter')).toBe(true);
    gate.calls = [];
    keys = { openrouter: ours('gateway-key'), openai: own('o') };
    gate.scripts = { openai: [unreachable] };
    expect((await ask({ routing: 'pinned', source: 'openai', model: 'gpt-4o-mini' })).status).toBeGreaterThanOrEqual(400);
    expect(gate.calls.every((c) => c.provider === 'openai')).toBe(true);
  });

  it('a free turn, a lock and an older client stay where they are', async () => {
    keys.gemini = ours('g');
    for (const [body, headers] of [
      [{ routing: 'auto' }, { 'X-Free-Only': 'true' }],
      [{ routing: 'auto', lockedSource: 'openrouter' }, {}],
      [{}, {}]
    ] as [Record<string, unknown>, Record<string, string>][]) {
      gate.calls = [];
      gate.scripts.openrouter = [unreachable, unreachable, unreachable, unreachable];
      expect((await ask(body, headers)).status).toBeGreaterThanOrEqual(400);
      expect(gate.calls.every((c) => c.provider === 'openrouter')).toBe(true);
    }
  });

  it('a connected person’s chat goes only to a service confirmed for it', async () => {
    keys.gemini = ours('g');
    account.connections = [{ id: 'c1', provider: 'google', status: 'active' }];
    gate.scripts.openrouter = [unreachable, unreachable, unreachable];
    expect((await ask({ routing: 'auto' })).status).toBeGreaterThanOrEqual(400);
    expect(gate.calls.every((c) => c.provider === 'openrouter')).toBe(true);
  });

  it('on a live stream the person sees who is asked next, and both attempts are on the receipt', async () => {
    keys.gemini = ours('g');
    gate.scripts.openrouter = [unreachable];
    const res = await fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': `user-${(seq += 1)}`, [CHAT_STREAM_HEADER]: CHAT_STREAM_V2 },
      body: JSON.stringify({ routing: 'auto', messages: [{ role: 'user', content: 'Explain how tides work in detail' }] })
    });
    const text = await res.text();
    expect(text).toMatch(/"phase":"switching"[^\n]*"provider":"gemini"/);
    const final = JSON.parse(/event: final\ndata: (.*)\n/.exec(text)![1]) as Answer & { attempts: { provider: string; ok: boolean }[] };
    expect(final.attempts.map((a) => [a.provider, a.ok])).toEqual([['openrouter', false], ['gemini', true]]);
    expect(isSharedKeyCapped()).toBe(false);
  });
});
