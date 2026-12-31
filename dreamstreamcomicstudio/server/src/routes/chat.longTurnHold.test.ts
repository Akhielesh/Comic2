// @vitest-environment node
// A turn that was only offered the repository tools, and then does work with them: it becomes a long turn under a second
// hold, and the two together cap it. The real routes, engine and usage enforcer run against an in-memory budget; the
// model provider, the repository tools and the database are fakes. No network.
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
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => [{ id: 'c1', user_id: 'u', connector_id: 'github', status: 'connected', account_identifier: 'octo', metadata: { github: { workspaces: [] } } }]
}));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const model = {
    id: 'vendor/coder',
    name: 'Coder',
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools', 'temperature'],
    costClass: 'paid',
    pricing: { promptPerToken: 0.000003, completionPerToken: 0.000015, imagePerImage: 0, requestFlat: 0 }
  };
  return { ...actual, getCatalog: async () => ({ models: [model], fetchedAt: Date.now(), degraded: false }) };
});

const ran = vi.hoisted(() => ({ tools: [] as string[] }));
vi.mock('../ai/tools/registry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/tools/registry.js')>();
  return {
    ...actual,
    resolveTools: (...input: Parameters<typeof actual.resolveTools>) =>
      actual.resolveTools(...input).map((tool) =>
        tool.name.startsWith('repo_')
          ? {
              ...tool,
              execute: async () => {
                ran.tools.push(tool.name);
                return { content: `${tool.name} done` };
              }
            }
          : tool
      )
  };
});

/** What the model does next: a tool it calls, `fail`, or (when nothing is left) the answer. */
const model = vi.hoisted(() => ({ steps: [] as (string | 'fail')[], costUsd: 0.001, calls: 0, heldAtCall: [] as number[], held: () => 0 }));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/gateway.js')>();
  const generateText = async (req: { model: string; tools?: unknown[] }) => {
    model.calls += 1;
    model.heldAtCall.push(model.held());
    const step = model.steps.shift();
    if (step === 'fail') throw new Error('provider down');
    const usage = { promptTokens: 10, completionTokens: 10, totalTokens: 20, costUsd: model.costUsd };
    if (step && req.tools?.length) return { text: '', model: req.model, usage, toolCalls: [{ id: `c${model.calls}`, name: step, arguments: '{"repo":"octo/shop"}' }] };
    return { text: 'Here is where it stands.', model: req.model, usage };
  };
  return { ...actual, getProvider: () => ({ id: 'openrouter', generateText, generateTextStream: generateText, generateImage: vi.fn(), listModels: async () => [] }) };
});

type Row = { id: string; usd: number; status: 'RESERVED' | 'SETTLED' | 'RELEASED' };
const db = vi.hoisted(() => ({ rows: [] as Row[], budget: 10 }));
vi.mock('../services/billingLedger.js', () => ({
  recordUnreservedHelperUsage: vi.fn(),
  getBillingSummary: vi.fn(),
  reserveUsageTokens: async (input: { reservationId?: string; estimate: unknown; governed?: boolean; skipWalletLimits?: boolean }) => ({
    allowed: true,
    reservation: { reservationId: input.reservationId, byokBypass: false, estimated: input.estimate, usage: {}, governed: input.governed === true, walletSkipped: input.skipWalletLimits === true }
  }),
  settleReservation: async (input: { reservationId: string; actual: { estimatedProviderCostUsd: number } }) => {
    Object.assign(db.rows.find((r) => r.id === input.reservationId) || {}, { status: 'SETTLED', usd: input.actual.estimatedProviderCostUsd });
    return { actualCt: 0, billableUsd: 0, providerCostUsd: input.actual.estimatedProviderCostUsd, reservationReleased: true };
  },
  releaseReservation: async (input: { reservationId: string }) => {
    Object.assign(db.rows.find((r) => r.id === input.reservationId) || {}, { status: 'RELEASED' });
  }
}));
vi.mock('../services/costEstimator.js', () => {
  const est = (usd: number) => ({ currency: 'USD', ctPerUsd: 10_000, markup: 1, estimatedProviderCostUsd: usd, estimatedBillableUsd: usd, estimatedCt: 1, lines: [], modelPricing: {} });
  return {
    buildEstimateFromRequestBody: (provider: string, id: string, operation: string, _body: unknown, more = {}) => ({ provider, model: id, operation, ...more }),
    estimateCharge: async () => est(0.001),
    buildSettleEstimateFromUsage: async (_seed: unknown, usage?: { providerCostUsd?: number }) => est(usage?.providerCostUsd ?? 0.001)
  };
});
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: async () => false }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: async () => [] }));

const allowance = await import('../services/platformAllowance.js');
const { catalogHoldFloorUsd, chatHoldTokens, chatRouter } = await import('./chat.js');
const { errorHandler } = await import('../middleware/errors.js');
const { MAX_TOOL_ITERATIONS, TOOL_BUDGET_NOTICE } = await import('../ai/chat.js');
const { LONG_TURN_ROUNDS } = await import('../ai/longTurn.js');

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: 'user-1', email: 'tester@example.com' };
  r.apiKeys = { providerKeys: { openrouter: { key: 'sk-platform', byok: false } } };
  if (req.header('x-test-admin')) r.accessProfile = { isAdmin: true };
  next();
});
app.use('/api/chat', chatRouter);
app.use(errorHandler);
let server: Server;
let base = '';
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const active = () => db.rows.filter((r) => r.status !== 'RELEASED').reduce((sum, r) => sum + r.usd, 0);
beforeEach(() => {
  allowance.__resetPlatformAllowance();
  allowance.__setMeteringEnabledForTests(true);
  allowance.setUsageBudgetRpc({
    tryReserve: async ({ reservationId, estimateUsd, event }) => {
      const allowed = active() + estimateUsd <= db.budget;
      // The automatic memory after an answer holds for itself and is no part of the turn.
      if (allowed && event.operation === 'chat.completion') db.rows.push({ id: reservationId, usd: estimateUsd, status: 'RESERVED' });
      return { governed: true, allowed, period: 'lifetime', pct_used: 50, pct_left: 50 };
    },
    status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
    adminList: async () => []
  });
  Object.assign(db, { rows: [], budget: 10 });
  Object.assign(model, { steps: [], costUsd: 0.001, calls: 0, heldAtCall: [], held: active });
  ran.tools = [];
});

/** May be about their code: an ordinary turn that has the tools (chatIntent.ts). */
const MAYBE = 'fix the login bug in my app';
const send = async (path: string, content = MAYBE, headers: Record<string, string> = {}) => {
  const res = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ model: 'vendor/coder', messages: [{ role: 'user', content }] })
  });
  const text = await res.text();
  const final = path === '/stream' ? /event: final\ndata: (.+)/.exec(text)?.[1] : text;
  return { status: res.status, text, reply: final ? JSON.parse(final) : null };
};
const times = (n: number, step: string) => Array.from({ length: n }, () => step);
const statuses = () => db.rows.map((r) => r.status);

describe.each(['/', '/stream'])('a turn that may be about their code (%s)', (path) => {
  it('becomes a long one with the first tool that does work, under a second hold that is given back', async () => {
    model.steps = ['repo_browse', ...times(14, 'repo_write')];
    const { reply } = await send(path);
    expect(ran.tools).toHaveLength(15);
    expect(ran.tools.length).toBeGreaterThan(MAX_TOOL_ITERATIONS);
    expect(reply.text).toBe('Here is where it stands.');
    expect(statuses()).toEqual(['SETTLED', 'RELEASED']);
    expect(db.rows[0].usd).toBeCloseTo(0.001 * 16, 6);
    // One hold until the first commit was asked for, and both from then on.
    expect(new Set(model.heldAtCall.slice(0, 2)).size).toBe(1);
    expect(model.heldAtCall[2]).toBeGreaterThan(model.heldAtCall[1]);
    expect(new Set(model.heldAtCall.slice(2, 16)).size).toBe(1);
  });

  it('the two holds are together what a long turn holds from the start', async () => {
    model.steps = ['repo_write'];
    await send(path);
    const both = model.heldAtCall[1];
    const one = model.heldAtCall[0];
    // The same context, worked back from the ordinary hold.
    const usd = async (inputTokens: number, long: boolean) => {
      const t = chatHoldTokens({ tools: [{}], ...(long ? { maxToolRounds: LONG_TURN_ROUNDS } : {}) }, inputTokens);
      return (await catalogHoldFloorUsd(['vendor/coder'], t.inputTokens, t.outputTokens))!;
    };
    let [low, high] = [0, 200_000];
    while (high - low > 1) {
      const mid = Math.floor((low + high) / 2);
      if ((await usd(mid, false)) < one) low = mid;
      else high = mid;
    }
    expect(both).toBeCloseTo(await usd(high, true), 3);
  });

  it('stays an ordinary one while it only looks around: nine rounds, one hold', async () => {
    model.steps = times(30, 'repo_browse');
    const { reply } = await send(path);
    expect(ran.tools).toHaveLength(MAX_TOOL_ITERATIONS);
    expect(statuses()).toEqual(['SETTLED']);
    expect(new Set(model.heldAtCall).size).toBe(1);
    expect(reply.notices.some((n: { message: string }) => n.message.includes(`${MAX_TOOL_ITERATIONS}-step tool limit`))).toBe(true);
  });

  it('stays an ordinary one when too little usage is left for the second hold, and still does what fits', async () => {
    await send(path);
    const one = db.rows.length && model.heldAtCall[0];
    Object.assign(db, { rows: [], budget: Number(one) * 1.2 });
    ran.tools = [];
    model.steps = times(30, 'repo_write');
    const { status, reply } = await send(path);
    expect(status).toBe(200);
    expect(ran.tools).toHaveLength(MAX_TOOL_ITERATIONS);
    expect(statuses()).toEqual(['SETTLED']);
    expect(reply.text).toBe('Here is where it stands.');
  });

  it('spends no more than both holds: past the first it goes on, past both it stops', async () => {
    model.steps = ['repo_write'];
    await send(path);
    const [one, both] = model.heldAtCall;
    expect(both).toBeGreaterThan(one * 1.5);
    Object.assign(db, { rows: [] });
    Object.assign(model, { calls: 0, heldAtCall: [], costUsd: one * 0.6, steps: times(30, 'repo_write') });
    ran.tools = [];
    const { reply } = await send(path);
    const paid = one * 0.6;
    expect(ran.tools).toHaveLength(Math.floor(both / paid));
    expect(ran.tools.length).toBeGreaterThan(1);
    expect(reply.notices.some((n: { message: string }) => n.message === TOOL_BUDGET_NOTICE)).toBe(true);
    expect(statuses()).toEqual(['SETTLED', 'RELEASED']);
  });

  it('settles what it spent and gives the second hold back when it fails half way', async () => {
    model.steps = ['repo_write', 'repo_run', ...times(6, 'fail')];
    await send(path);
    expect(ran.tools).toEqual(['repo_write', 'repo_run']);
    expect(statuses()).toEqual(['SETTLED', 'RELEASED']);
    expect(db.rows[0].usd).toBeCloseTo(0.002, 6);
  });

  it('one that starts with looking alone gets the rest with the first look, and does the work in the same turn', async () => {
    const asked = 'the prices are off by a cent again';
    model.steps = ['repo_browse', 'repo_read', ...times(12, 'repo_write'), 'repo_ship'];
    const { reply } = await send(path, asked);
    expect(ran.tools).toEqual(['repo_browse', 'repo_read', ...times(12, 'repo_write'), 'repo_ship']);
    expect(reply.text).toBe('Here is where it stands.');
    expect(statuses()).toEqual(['SETTLED', 'RELEASED']);
    // The work cannot start before the look.
    Object.assign(db, { rows: [] });
    ran.tools = [];
    model.steps = ['repo_write'];
    await send(path, asked);
    expect(ran.tools).toEqual([]);
    expect(statuses()).toEqual(['SETTLED']);
  });

  it('needs no hold where none applies', async () => {
    model.steps = times(30, 'repo_run');
    await send(path, MAYBE, { 'x-test-admin': '1' });
    expect(ran.tools).toHaveLength(LONG_TURN_ROUNDS);
    expect(db.rows).toEqual([]);
  });

  it('a turn known to be work holds once, from the start', async () => {
    model.steps = times(12, 'repo_write');
    await send(path, 'Fix the total in octo/shop and open a pull request');
    expect(ran.tools).toHaveLength(12);
    expect(statuses()).toEqual(['SETTLED']);
  });
});
