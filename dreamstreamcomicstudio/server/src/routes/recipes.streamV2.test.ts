// @vitest-environment node
// A recipe run speaks the chat's version 2 stream (shared/chatStream.ts): what it is doing while it works, the cause as
// data when it fails, a refusal inside the open stream, and a run that outlives its connection (ai/turnLog.ts). Without
// the header the stream is what it was. No database, provider or network.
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
vi.mock('../connectors/store.js', () => ({ listConnections: async () => [] }));

vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const entry = (id: string, out: string[], promptPerToken = 0, completionPerToken = 0) => ({
    id,
    name: id,
    supportsImageOutput: out.includes('image'),
    outputModalities: out,
    inputModalities: ['text'],
    supportedParameters: out.includes('text') ? ['tools', 'temperature'] : [],
    costClass: promptPerToken ? 'paid' : 'free_verified',
    pricing: { promptPerToken, completionPerToken, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...actual,
    getCatalog: async () => ({
      models: [entry('vendor/expensive', ['text'], 0.000015, 0.000075), entry('vendor/image-only', ['image'])],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});

const enforcer = vi.hoisted(() => ({ reserve: vi.fn(), settle: vi.fn(), release: vi.fn() }));
vi.mock('../services/usageEnforcer.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/usageEnforcer.js')>()),
  reserveForOperation: enforcer.reserve,
  settleReservedOperation: enforcer.settle,
  releaseReservedOperation: enforcer.release,
  attachBillingToPayload: (payload: unknown) => payload
}));

const runner = vi.hoisted(() => ({ runRecipe: vi.fn() }));
vi.mock('../ai/recipes/runRecipe.js', () => ({ runRecipe: runner.runRecipe }));

vi.mock('../services/recipes.js', () => ({
  listRecipes: async () => [],
  getRecipe: async () => null,
  saveRecipe: async () => null,
  deleteRecipe: async () => false
}));

const { recipesRouter } = await import('./recipes.js');
const { errorHandler } = await import('../middleware/errors.js');
const { chatRouter } = await import('./chat.js');
const { withSpentUsage } = await import('../ai/usage.js');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: 'user-1', email: 'tester@example.com' };
  r.apiKeys = { providerKeys: { openrouter: { key: 'sk-platform', byok: false } } };
  next();
});
app.use('/api/recipes', recipesRouter);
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

const post = (path: string, body: unknown, v2 = true) =>
  fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(v2 ? { 'X-Chat-Stream': '2' } : {}) }, body: JSON.stringify(body) });
const eventsOf = (text: string) =>
  text
    .split('\n\n')
    .filter((r) => r.startsWith('event:'))
    .map((r) => {
      const [event, data] = r.split('\n');
      return { event: event.slice(7), data: JSON.parse(data.slice(6)) as Record<string, any> };
    });
const run = async (extra: Record<string, unknown> = {}, v2 = true) =>
  eventsOf(await (await post('/api/recipes/run', { recipe: { title: 'x', prompt: 'go' }, model: 'vendor/expensive', messages: [{ role: 'user', content: 'go' }], ...extra }, v2)).text());

beforeEach(() => {
  enforcer.reserve.mockReset().mockImplementation(async (input: { fallbackModel: string }) => ({
    allowed: true,
    reservation: { reservationId: 'r1', byokBypass: false, estimated: {}, usage: {} },
    seed: {},
    provider: 'openrouter',
    model: input.fallbackModel
  }));
  enforcer.settle.mockReset().mockResolvedValue(null);
  enforcer.release.mockReset().mockResolvedValue(undefined);
  runner.runRecipe.mockReset().mockImplementation(async (input: { model: string }) => ({
    text: 'Recipe done.',
    model: input.model,
    artifacts: [],
    activities: [],
    usage: { promptTokens: 10, candidatesTokens: 10, totalTokens: 20, providerCostUsd: 0.01 }
  }));
});


describe('POST /api/recipes/run in version 2', () => {
  it('says what it is doing and how the answer ended', async () => {
    runner.runRecipe.mockImplementationOnce(async (input: any) => {
      input.live.onStatus({ phase: 'asking', model: input.model });
      input.live.onToolEvent({ phase: 'start', tool: 'web_search', index: 0, iteration: 1 });
      input.onDelta({ content: 'Let me' });
      input.live.onReset();
      input.onDelta({ content: 'Done.' });
      return { text: 'Done.', model: input.model, artifacts: [], activities: ['Next'], usage: { totalTokens: 20, providerCostUsd: 0.01 }, finishReason: 'length' };
    });
    const got = await run();
    expect(got.map((e) => e.event)).toEqual(['status', 'meta', 'status', 'agent_step', 'delta', 'reset', 'delta', 'answer_done', 'final']);
    expect(got.at(-1)!.data).toMatchObject({ text: 'Done.', finishReason: 'length', activities: ['Next'], timings: { totalMs: expect.any(Number) } });
  });

  it('a failed run arrives as its cause, with what it spent settled once', async () => {
    runner.runRecipe.mockRejectedValueOnce(withSpentUsage(Object.assign(new Error('raw upstream words'), { status: 504, publicCode: 'MODEL_TIMEOUT' }), { totalTokens: 40, providerCostUsd: 0.02 }));
    const got = await run();
    expect(got.at(-1)).toMatchObject({ event: 'error', data: { code: 'MODEL_TIMEOUT', retryable: true, model: 'vendor/expensive' } });
    expect(JSON.stringify(got)).not.toContain('raw upstream words');
    expect(enforcer.settle).toHaveBeenCalledTimes(1);
    expect(enforcer.release).not.toHaveBeenCalled();
  });

  it('a refusal arrives inside the stream, with its status and code', async () => {
    const got = await run({ recipe: { title: 'x', prompt: 'go', parameters: [{ key: 'topic', input_type: 'string', requirement: 'required', description: 't' }] } });
    expect(got.at(-1)).toMatchObject({ event: 'refused', data: { status: 422, body: { error: { code: 'RECIPE_MISSING_PARAMS' } } } });
    expect(enforcer.reserve).not.toHaveBeenCalled();
  });

  it('a billing write that failed never turns a written answer into a failure', async () => {
    enforcer.settle.mockRejectedValueOnce(new Error('ledger down'));
    expect((await run()).at(-1)).toMatchObject({ event: 'final', data: { text: 'Recipe done.' } });
    enforcer.settle.mockRejectedValueOnce(new Error('ledger down'));
    expect((await run({}, false)).at(-1)).toMatchObject({ event: 'final', data: { text: 'Recipe done.' } });
  });

  it('a run left part-way is picked up by its id', async () => {
    let finish!: () => void;
    const held = new Promise<void>((r) => { finish = r; });
    let started!: () => void;
    const running = new Promise<void>((r) => { started = r; });
    runner.runRecipe.mockImplementationOnce(async (input: any) => {
      input.onDelta({ content: 'First half, ' });
      started();
      await held;
      input.onDelta({ content: 'second half.' });
      return { text: 'First half, second half.', model: input.model, artifacts: [], activities: [], usage: { totalTokens: 20, providerCostUsd: 0.01 } };
    });
    const runId = 'recipe-run-id-for-tests-1';
    const ac = new AbortController();
    const first = fetch(`${base}/api/recipes/run`, {
      method: 'POST',
      signal: ac.signal,
      headers: { 'content-type': 'application/json', 'X-Chat-Stream': '2' },
      body: JSON.stringify({ recipe: { title: 'x', prompt: 'go' }, model: 'vendor/expensive', messages: [{ role: 'user', content: 'go' }], runId })
    }).then((r) => r.text()).catch(() => undefined);
    await running;
    ac.abort();
    await first;
    const again = post(`/api/chat/turns/${runId}/resume`, {}).then((r) => r.text());
    await new Promise((r) => setTimeout(r, 40));
    finish();
    const got = eventsOf(await again);
    expect(got[0].event).toBe('resumed');
    expect(got.at(-1)).toMatchObject({ event: 'final', data: { text: 'First half, second half.' } });
    expect(runner.runRecipe).toHaveBeenCalledTimes(1);
    expect(enforcer.settle).toHaveBeenCalledTimes(1);
  });

  it('without the header nothing new is sent', async () => {
    const got = await run({}, false);
    expect(got.map((e) => e.event)).toEqual(['meta', 'final']);
    expect(runner.runRecipe.mock.calls[0][0].live).toBeUndefined();
    expect(got[1].data).not.toHaveProperty('timings');
  });
});
