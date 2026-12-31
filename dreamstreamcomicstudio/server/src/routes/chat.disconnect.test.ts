// @vitest-environment node
// code-chat-stop-keeps-spending: Stop, deleting a chat, a reload or a closed tab closes the
// client's connection. Before the fix the server never noticed: every tool round and model call
// still ran, the whole turn was settled against the allowance, and `final` went to a dead socket.
// Now the route aborts the turn when its connection closes (stopOnClose): no further provider call
// or tool runs, the hold settles at no more than what was really spent, and nothing is written back.
// A real HTTP server, the REAL chat engine and usage enforcer; only the provider, one tool, the
// swarm and the budget database are fakes (the harness of chat.usageBudget.test.ts). No network.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

// ── No database, no network ──────────────────────────────────────────────────────────────────
vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseAdmin: () => {
    throw new Error('no database in tests');
  }
}));
vi.mock('../services/mcpRegistry.js', () => ({ enabledMcpConfigs: async () => [] }));
vi.mock('../services/customAgents.js', () => ({ loadCustomAgentDefinitions: async () => [] }));
const stats = vi.hoisted(() => ({ recorded: 0 }));
vi.mock('../services/modelStats.js', () => ({
  recordModelUsage: () => {
    stats.recorded += 1;
  }
}));
vi.mock('../services/modelAccessPolicy.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/modelAccessPolicy.js')>()),
  assertModelAllowedForUser: async () => ({})
}));
const memory = vi.hoisted(() => ({ remembered: 0 }));
vi.mock('../services/userMemory.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/userMemory.js')>()),
  buildUserMemoryBlock: async () => null,
  rememberUserMemories: async () => {
    memory.remembered += 1;
  }
}));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const textModel = (id: string, promptPerToken = 0, completionPerToken = 0) => ({
    id,
    name: id,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools', 'temperature'],
    costClass: promptPerToken || completionPerToken ? 'paid' : 'free_verified',
    pricing: { promptPerToken, completionPerToken, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...actual,
    getCatalog: async () => ({
      models: [textModel('vendor/small:free'), textModel('vendor/pricey', 0.000015, 0.000075)],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});

/** A promise with its resolver (the test's hand on the server's timeline). */
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const untilAborted = (signal?: AbortSignal, ms = 4_000) =>
  new Promise<void>((resolve) => {
    if (!signal) return setTimeout(resolve, ms);
    if (signal.aborted) return resolve();
    signal.addEventListener('abort', () => resolve(), { once: true });
    setTimeout(resolve, ms);
  });

// The tool a turn runs (offered as an MCP tool, so nothing real executes): it reports that it
// started, then waits for the turn's stop the way a real fetch-based tool does.
const probe = vi.hoisted(() => ({
  /** How long the tool runs when nobody stops the turn. */
  waitMs: 4_000,
  runs: 0,
  signals: [] as (AbortSignal | undefined)[],
  started: null as null | { resolve: () => void; promise: Promise<void> }
}));
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/tools/mcpClient.js')>()),
  buildMcpTools: async () => [
    {
      name: 'mcp_probe_search',
      description: 'Search the probe index.',
      parameters: { type: 'object', properties: { query: { type: 'string' } } },
      execute: async (_args: unknown, signal?: AbortSignal) => {
        probe.runs += 1;
        probe.signals.push(signal);
        probe.started?.resolve();
        await untilAborted(signal, probe.waitMs);
        return { content: 'probe results' };
      }
    }
  ]
}));

// The provider behind the gateway. Each model call takes the next scripted step.
// `holdUntilStop`: a buffered call still out when the stop lands. The provider lets it finish (the
// vendor bills it either way) and returns its real usage (providers/openrouter.stop.test.ts).
type Step = { toolCall?: boolean; costUsd: number; slowDeltas?: number; holdUntilStop?: boolean };
const engine = vi.hoisted(() => ({
  script: [] as Step[],
  /** Every model call (`system`: the start of its system prompt, which tells the turn from a helper). */
  calls: [] as { model: string; costUsd: number; sawStop?: boolean; system?: string }[],
  answerStarted: null as null | { resolve: () => void; promise: Promise<void> },
  swarm: vi.fn()
}));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ai/gateway.js')>();
  type Req = { model: string; signal?: AbortSignal; messages: { role: string; content: unknown }[] };
  const run = async (req: Req, onDelta?: (d: { content?: string }) => void) => {
    const step = engine.script.shift() ?? { costUsd: 0.001 };
    const system = String(req.messages[0]?.role === 'system' ? req.messages[0].content : '').slice(0, 80);
    const call: { model: string; costUsd: number; sawStop?: boolean; system?: string } = { model: req.model, costUsd: step.costUsd, system };
    engine.calls.push(call);
    const usage = { promptTokens: 100, completionTokens: 20, totalTokens: 120, costUsd: step.costUsd };
    if (step.holdUntilStop) {
      engine.answerStarted?.resolve();
      for (let i = 0; i < 400 && !req.signal?.aborted; i += 1) await new Promise((r) => setTimeout(r, 10));
      call.sawStop = req.signal?.aborted === true;
      return { text: 'A long, careful answer.', model: req.model, usage };
    }
    if (step.toolCall) {
      return { text: '', model: req.model, usage, toolCalls: [{ id: 'call-1', name: 'mcp_probe_search', arguments: '{"query":"tides"}' }] };
    }
    if (step.slowDeltas && onDelta) {
      // A long answer streaming word by word; a cut stream returns what it sent (no usage chunk).
      let text = '';
      for (let i = 0; i < step.slowDeltas; i += 1) {
        if (req.signal?.aborted) {
          call.sawStop = true;
          call.costUsd = 0;
          return { text, model: req.model, usage: {} };
        }
        const word = `word${i} `;
        text += word;
        onDelta({ content: word });
        if (i === 0) engine.answerStarted?.resolve();
        await new Promise((r) => setTimeout(r, 20));
      }
      return { text, model: req.model, usage };
    }
    const text = 'Here is your answer.';
    onDelta?.({ content: text });
    return { text, model: req.model, usage };
  };
  const provider = {
    id: 'openrouter',
    generateText: async (req: Req) => run(req),
    generateTextStream: async (req: Req, _ctx: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta),
    generateImage: async () => {
      throw new Error('no image calls in this test');
    },
    listModels: async () => []
  };
  return { ...actual, getProvider: () => provider };
});
vi.mock('../ai/agents/orchestrator.js', () => ({ runSwarm: engine.swarm }));

// ── The budget database + ledger (as chat.usageBudget.test.ts) ──────────────────────────────
type Ev = { userId: string; reservationId: string; costUsd: number; status: 'RESERVED' | 'SETTLED' | 'RELEASED'; operation: string };
const db = vi.hoisted(() => ({ events: [] as Ev[] }));
const ledger = vi.hoisted(() => ({
  recordUnreservedHelperUsage: vi.fn(),
  reserveUsageTokens: vi.fn(),
  settleReservation: vi.fn(),
  releaseReservation: vi.fn(),
  getBillingSummary: vi.fn()
}));
vi.mock('../services/billingLedger.js', () => ledger);
vi.mock('../services/costEstimator.js', () => {
  const price = (model?: string) => (/:free$/.test(model || '') ? 0 : 0.05);
  const est = (usd: number, model?: string) => ({
    currency: 'USD',
    ctPerUsd: 10_000,
    markup: 1.3,
    estimatedProviderCostUsd: usd,
    estimatedBillableUsd: usd * 1.3,
    estimatedCt: Math.round(usd * 13_000),
    lines: [],
    modelPricing: { model }
  });
  return {
    buildEstimateFromRequestBody: (provider: string, model: string, operation: string, _body: unknown, explicit: Record<string, unknown> = {}) => ({
      provider,
      model,
      operation,
      ...explicit
    }),
    estimateCharge: async (seed: { model?: string }) => est(price(seed.model), seed.model),
    // A call that reported its cost settles at that cost; one that reported none is priced (here:
    // at the hold's own price, so a "settled ≤ held" check still means something).
    buildSettleEstimateFromUsage: async (seed: { model?: string }, usage?: { providerCostUsd?: number; partialProviderCostUsd?: number }) =>
      est(usage?.providerCostUsd ?? usage?.partialProviderCostUsd ?? price(seed.model), seed.model)
  };
});
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: vi.fn(async () => false) }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: vi.fn(async () => []) }));

const allowance = await import('../services/platformAllowance.js');
const { chatRouter, stopOnClose } = await import('./chat.js');
const { errorHandler } = await import('../middleware/errors.js');
const { __resetTurnRunsForTests, drainTurns } = await import('../ai/turnLog.js');
const { TurnStoppedError } = await import('../ai/abort.js');
const { withSpentUsage } = await import('../ai/usage.js');

const installFakeRpc = () =>
  allowance.setUsageBudgetRpc({
    tryReserve: async ({ userId, reservationId, estimateUsd, event }) => {
      db.events.push({ userId, reservationId, costUsd: estimateUsd, status: 'RESERVED', operation: String(event.operation) });
      return { governed: true, allowed: true, pct_used: 1, pct_left: 99 };
    },
    status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
    adminList: async () => []
  });

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: String(req.header('x-test-user') || 'user-1'), email: 'tester@example.com' };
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

let userSeq = 0;
const freshUser = () => `stop-user-${++userSeq}-${Date.now()}`;
const turnEvents = (user: string) => db.events.filter((e) => e.userId === user && e.operation === 'chat.completion');
const incurred = () => engine.calls.reduce((s, c) => s + c.costUsd, 0);

/** The turn's hold left RESERVED: wait until the server settled or released it. */
const settledTurn = async (user: string): Promise<Ev> => {
  for (let i = 0; i < 200; i += 1) {
    const ev = turnEvents(user)[0];
    if (ev && ev.status !== 'RESERVED') return ev;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error('the turn was never settled or released');
};

/**
 * Open a turn and cut the connection when `cut` resolves — what Stop (an aborted fetch), deleting
 * the chat, a reload and a closed tab all do to the server. Returns the SSE text read before the cut.
 */
const openThenCut = async (path: string, body: unknown, user: string, cut: Promise<void>, headers: Record<string, string> = {}): Promise<string> => {
  const ac = new AbortController();
  let seen = '';
  // Not awaited: the buffered endpoint sends nothing (not even headers) until the turn ends.
  const reading = fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': user, ...headers },
    body: JSON.stringify(body),
    signal: ac.signal
  })
    .then(async (res) => {
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        seen += decoder.decode(value, { stream: true });
      }
    })
    .catch(() => undefined /* the cut */);
  await cut;
  await new Promise((r) => setTimeout(r, 40)); // let the events already sent reach the reader
  ac.abort();
  await reading;
  return seen;
};

const ask = (content: string, extra: Record<string, unknown> = {}) => ({
  messages: [{ role: 'user', content }],
  model: 'vendor/pricey',
  source: 'openrouter',
  mcpServers: [{ id: 'probe', name: 'Probe', url: 'https://mcp.example.test/sse' }],
  ...extra
});

beforeEach(() => {
  __resetTurnRunsForTests();
  allowance.__resetPlatformAllowance();
  allowance.__setMeteringEnabledForTests(true);
  installFakeRpc();
  db.events = [];
  engine.script = [];
  engine.calls = [];
  engine.answerStarted = null;
  engine.swarm.mockReset();
  probe.waitMs = 4_000;
  probe.runs = 0;
  probe.signals = [];
  probe.started = null;
  stats.recorded = 0;
  memory.remembered = 0;
  ledger.reserveUsageTokens.mockReset().mockImplementation(async (input: { reservationId?: string; estimate: unknown; governed?: boolean }) => ({
    allowed: true,
    reservation: { reservationId: input.reservationId ?? 'wallet-res', byokBypass: false, estimated: input.estimate, usage: {}, governed: input.governed === true }
  }));
  ledger.settleReservation.mockReset().mockImplementation(async (input: { reservationId: string; actual: { estimatedProviderCostUsd: number } }) => {
    const ev = db.events.find((e) => e.reservationId === input.reservationId);
    if (ev) Object.assign(ev, { status: 'SETTLED', costUsd: input.actual.estimatedProviderCostUsd });
    return { actualCt: 0, billableUsd: 0, providerCostUsd: input.actual.estimatedProviderCostUsd, reservationReleased: true };
  });
  ledger.releaseReservation.mockReset().mockImplementation(async (input: { reservationId: string }) => {
    const ev = db.events.find((e) => e.reservationId === input.reservationId);
    if (ev) ev.status = 'RELEASED';
  });
});

describe('a closed connection ends the chat turn on the server', () => {
  it('/stream, closed while a tool runs: no further model call or tool, settled ≤ what was spent, no final', async () => {
    const user = freshUser();
    probe.started = deferred();
    // Round 1 asks for the tool; round 2 would answer — it must never be asked for.
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
    const seen = await openThenCut('/api/chat/stream', ask('Look up the tides for me'), user, probe.started.promise);
    const ev = await settledTurn(user);

    expect(seen).toContain('event: agent_step'); // the turn really was mid-tool when it was cut
    expect(probe.signals[0]?.aborted).toBe(true); // the tool got the turn's stop
    expect(engine.calls).toHaveLength(1);
    expect(probe.runs).toBe(1);
    expect(ev.status).toBe('SETTLED'); // round 1 was spent, so it settles (never a silent release)
    expect(ev.costUsd).toBeLessThanOrEqual(incurred() + 1e-9);
    expect(ev.costUsd).toBeCloseTo(0.004, 9);
    // Recorded as stopped, not as a failure.
    const settle = ledger.settleReservation.mock.calls.at(-1)?.[0] as { metadata?: Record<string, unknown> };
    expect(settle.metadata).toMatchObject({ stopped: true });
    expect(settle.metadata).not.toHaveProperty('failed');
    // No answer was built: no model-usage record, no auto-memory write-back.
    expect(stats.recorded).toBe(0);
    expect(memory.remembered).toBe(0);
  });

  it('/stream, closed while the answer streams: the provider stops, one call, no retry, settled ≤ the hold', async () => {
    const user = freshUser();
    engine.answerStarted = deferred();
    engine.script = [{ costUsd: 0.02, slowDeltas: 200 }];
    await openThenCut('/api/chat/stream', ask('Write me a long essay'), user, engine.answerStarted.promise);
    const ev = await settledTurn(user);

    expect(engine.calls).toHaveLength(1);
    expect(engine.calls[0].sawStop).toBe(true); // the stream saw the stop and ended early
    expect(ev.status).toBe('SETTLED'); // what streamed is metered and settled, the rest released
    const held = Math.max(...ledger.reserveUsageTokens.mock.calls.map((c) => Number((c[0] as { estimate: { estimatedProviderCostUsd: number } }).estimate.estimatedProviderCostUsd)));
    expect(ev.costUsd).toBeLessThanOrEqual(held + 1e-9);
    expect(stats.recorded).toBe(0);
  });

  it('buffered POST / (the fallback), closed while a tool runs: the same stop, no answer sent', async () => {
    const user = freshUser();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.003 }, { costUsd: 0.5 }];
    await openThenCut('/api/chat', ask('Look up the tides for me'), user, probe.started.promise);
    const ev = await settledTurn(user);

    expect(engine.calls).toHaveLength(1);
    expect(probe.runs).toBe(1);
    expect(ev.status).toBe('SETTLED');
    expect(ev.costUsd).toBeCloseTo(0.003, 9);
    expect(stats.recorded).toBe(0);
  });

  it('buffered POST /, closed during a long model call: it finishes, is billed at its real usage, nothing more runs', async () => {
    const user = freshUser();
    engine.answerStarted = deferred();
    engine.script = [{ costUsd: 0.02, holdUntilStop: true }, { costUsd: 0.5 }];
    const seen = await openThenCut('/api/chat', ask('Think hard about the tides'), user, engine.answerStarted.promise);
    const ev = await settledTurn(user);

    expect(engine.calls).toHaveLength(1); // no tool round, no answer, no memory write-back after it
    expect(engine.calls[0].sawStop).toBe(true);
    expect(ev.status).toBe('SETTLED'); // the vendor billed the call: so does the turn (never $0)
    expect(ev.costUsd).toBeGreaterThan(0);
    expect(ev.costUsd).toBeCloseTo(0.02, 9);
    const held = Math.max(...ledger.reserveUsageTokens.mock.calls.map((c) => Number((c[0] as { estimate: { estimatedProviderCostUsd: number } }).estimate.estimatedProviderCostUsd)));
    expect(ev.costUsd).toBeLessThanOrEqual(held + 1e-9);
    expect(seen).not.toContain('A long, careful answer.');
    expect(stats.recorded).toBe(0);
  });

  it('/swarm: the agents get the turn’s stop; a stopped run settles only what its parts spent', async () => {
    const user = freshUser();
    const swarmStarted = deferred();
    let swarmSignal: AbortSignal | undefined;
    engine.swarm.mockImplementation(async (params: { signal?: AbortSignal; onProgress?: (t: unknown) => void }) => {
      swarmSignal = params.signal;
      params.onProgress?.({ goal: 'Compare three laptops', agents: [] });
      swarmStarted.resolve();
      await untilAborted(params.signal);
      // The planner and one agent had run when the stop landed (what runSwarm's wrapper attaches).
      throw withSpentUsage(new TurnStoppedError(), { promptTokens: 300, candidatesTokens: 40, totalTokens: 340, providerCostUsd: 0.006 });
    });
    await openThenCut('/api/chat/swarm', { messages: [{ role: 'user', content: 'Compare three laptops' }] }, user, swarmStarted.promise);
    const ev = await settledTurn(user);

    expect(swarmSignal?.aborted).toBe(true);
    expect(ev.status).toBe('SETTLED');
    expect(ev.costUsd).toBeCloseTo(0.006, 9);
    expect(stats.recorded).toBe(0);
  });

  // The reserve (and prepareChat before it) is an await of its own: a Stop, delete or reload in that
  // first moment closes the socket before the engine starts. 'close' fires once and is never
  // replayed, so a stop made after the reserve would never see it and the whole turn would run.
  for (const [route, path] of [['/stream', '/api/chat/stream'], ['buffered POST /', '/api/chat']] as const) {
    it(`${route}, closed while the turn is still being reserved: no model call or tool, the hold is released`, async () => {
      const user = freshUser();
      const reserving = deferred();
      const proceed = deferred();
      allowance.setUsageBudgetRpc({
        tryReserve: async ({ userId, reservationId, estimateUsd, event }) => {
          db.events.push({ userId, reservationId, costUsd: estimateUsd, status: 'RESERVED', operation: String(event.operation) });
          reserving.resolve();
          await proceed.promise; // the reserve round trip is still out when the person presses Stop
          return { governed: true, allowed: true, pct_used: 1, pct_left: 99 };
        },
        status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
        adminList: async () => []
      });
      engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
      probe.waitMs = 10;
      await openThenCut(path, ask('Look up the tides for me'), user, reserving.promise);
      await new Promise((r) => setTimeout(r, 60)); // the server has seen the close
      proceed.resolve();
      const ev = await settledTurn(user);

      expect(engine.calls).toHaveLength(0);
      expect(probe.runs).toBe(0);
      expect(ev.status).toBe('RELEASED');
      // The release records why: the stop's own reason, not the error's message.
      expect((ledger.releaseReservation.mock.calls.at(-1)?.[0] as { reason?: string }).reason).toBe('chat_stopped');
      expect(stats.recorded).toBe(0);
      expect(memory.remembered).toBe(0);
    });
  }

  it('stopOnClose sees a connection that had already closed before it was called', () => {
    const gone = { on: vi.fn(), writableEnded: false, destroyed: true, socket: { destroyed: true } };
    expect(stopOnClose(gone).aborted).toBe(true);
    // A live response whose request body was fully read (req.destroyed is true then) is not a stop.
    const live = { on: vi.fn(), writableEnded: false, destroyed: false, socket: { destroyed: false }, req: { destroyed: true } };
    expect(stopOnClose(live).aborted).toBe(false);
    // A response that already ended normally is never a stop.
    const ended = { on: vi.fn(), writableEnded: true, destroyed: true, socket: null };
    expect(stopOnClose(ended).aborted).toBe(false);
  });

  it('a Retry of the same turn ends the earlier run the server never saw close; it settles what it spent', async () => {
    const user = freshUser();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.004 }];
    // The first run's connection is never closed here: a phone that lost signal sent nothing.
    const first = fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': user },
      body: JSON.stringify(ask('Look up the tides for me', { turnId: 'turn-tides-1' }))
    }).then((r) => r.text());
    await probe.started.promise;

    engine.script = [{ costUsd: 0.006 }];
    probe.waitMs = 10;
    const retry = await (
      await fetch(`${base}/api/chat/stream`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-user': user },
        body: JSON.stringify(ask('Look up the tides for me', { turnId: 'turn-tides-1' }))
      })
    ).text();
    const firstText = await first;

    expect(probe.signals[0]?.aborted).toBe(true); // the earlier run's tool got the stop
    expect(firstText).not.toContain('event: final');
    expect(retry).toContain('event: final');
    for (let i = 0; i < 200 && turnEvents(user).some((e) => e.status === 'RESERVED'); i += 1) await new Promise((r) => setTimeout(r, 15));
    const [earlier, again] = turnEvents(user);
    expect(earlier).toMatchObject({ status: 'SETTLED' });
    expect(earlier.costUsd).toBeCloseTo(0.004, 9); // only what it had spent
    expect(again).toMatchObject({ status: 'SETTLED' });
  });

  it('only the same person’s same turn is ended: another person, another turn and a finished run are left alone', () => {
    const fakeRes = () => {
      const listeners: Array<() => void> = [];
      return {
        on: (_event: string, fn: () => void) => listeners.push(fn),
        writableEnded: false,
        destroyed: false,
        socket: { destroyed: false },
        end() {
          this.writableEnded = true;
          listeners.forEach((fn) => fn());
        }
      };
    };
    const turn = (userId: string, turnId: string) => ({ user: { id: userId }, body: { turnId } });
    const mineRes = fakeRes();
    const mine = stopOnClose(mineRes, turn('person-a', 'turn-1'));
    const theirs = stopOnClose(fakeRes(), turn('person-b', 'turn-1'));
    const other = stopOnClose(fakeRes(), turn('person-a', 'turn-2'));
    expect([mine.aborted, theirs.aborted, other.aborted]).toEqual([false, false, false]);

    const retry = stopOnClose(fakeRes(), turn('person-a', 'turn-1'));
    expect(mine.aborted).toBe(true);
    expect([theirs.aborted, other.aborted, retry.aborted]).toEqual([false, false, false]);

    // A run that finished normally is forgotten: a later request with its id stops nothing.
    const doneRes = fakeRes();
    const done = stopOnClose(doneRes, turn('person-c', 'turn-9'));
    doneRes.end();
    stopOnClose(fakeRes(), turn('person-c', 'turn-9'));
    expect(done.aborted).toBe(false);
    // No id, or one that is not an id: nothing is tracked.
    expect(stopOnClose(fakeRes(), { user: { id: 'person-a' }, body: { turnId: 'x'.repeat(500) } }).aborted).toBe(false);
    expect(retry.aborted).toBe(false);
  });

  it('a turn nobody stops still answers in full (a normal end is not a stop)', async () => {
    const user = freshUser();
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.006 }];
    // The tool waits for a stop that never comes: let it finish quickly.
    probe.waitMs = 10;
    const res = fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-test-user': user },
      body: JSON.stringify(ask('Look up the tides for me'))
    });
    const text = await (await res).text();

    expect(text).toContain('event: final');
    // Both rounds, then the server's own auto-memory write-back (which a stopped turn never runs).
    expect(engine.calls).toHaveLength(3);
    expect(engine.calls[2].system).toMatch(/long-term memory/);
    const ev = await settledTurn(user);
    expect(ev.status).toBe('SETTLED');
    expect(ev.costUsd).toBeCloseTo(0.01, 9);
    expect(stats.recorded).toBe(1);
  });
});

describe('a turn sent with a run id is kept while its connection is gone', () => {
  const V2 = { 'X-Chat-Stream': '2' };
  let n = 0;
  const newRunId = () => `run-id-for-tests-${String(++n).padStart(4, '0')}`;
  const call = (user: string, path: string, body: unknown = {}) =>
    fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': user, ...V2 }, body: JSON.stringify(body) });
  const events = (sse: string) =>
    sse
      .split('\n\n')
      .filter((r) => r.startsWith('event:'))
      .map((r) => {
        const [event, data] = r.split('\n');
        return { event: event.slice(7), data: JSON.parse(data.slice(6)) as Record<string, any> };
      });
  const wordsOf = (sse: string) => events(sse).filter((e) => e.event === 'delta').map((e) => e.data.content).join('');

  it('dropped while the answer is written: the same person gets all of it, for the one turn they paid for', async () => {
    const user = freshUser();
    const runId = newRunId();
    engine.answerStarted = deferred();
    engine.script = [{ costUsd: 0.02, slowDeltas: 25 }];
    const seen = await openThenCut('/api/chat/stream', ask('Write me an essay', { runId, turnId: 'turn-essay' }), user, engine.answerStarted.promise, V2);
    expect(seen).not.toContain('event: final');

    const again = await (await call(user, `/api/chat/turns/${runId}/resume`)).text();
    const got = events(again);
    expect(got[0]).toEqual({ event: 'resumed', data: { running: true } });
    expect(got[1].event).toBe('meta');
    const all = Array.from({ length: 25 }, (_, i) => `word${i} `).join('');
    expect(wordsOf(again)).toBe(all); // every word once, from the first
    expect(got.at(-1)).toMatchObject({ event: 'final', data: { text: all } });

    const ev = await settledTurn(user);
    expect(ev.status).toBe('SETTLED');
    expect(ev.costUsd).toBeCloseTo(0.02, 9);
    expect(turnEvents(user)).toHaveLength(1);
    expect(engine.calls[0].sawStop).toBeUndefined();
  });

  it('finished while nobody was there: the answer waits, and only for its own person', async () => {
    const user = freshUser();
    const runId = newRunId();
    probe.started = deferred();
    probe.waitMs = 80;
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.006 }];
    await openThenCut('/api/chat/stream', ask('Look up the tides for me', { runId }), user, probe.started.promise, V2);
    expect((await settledTurn(user)).costUsd).toBeCloseTo(0.01, 9);

    const other = await call(freshUser(), `/api/chat/turns/${runId}/resume`);
    expect(other.status).toBe(404);
    expect(((await other.json()) as { error: { code: string } }).error.code).toBe('TURN_NOT_KEPT');

    const before = engine.calls.length;
    const got = events(await (await call(user, `/api/chat/turns/${runId}/resume`)).text());
    expect(got[0]).toEqual({ event: 'resumed', data: { running: false } });
    expect(got.filter((e) => e.event === 'agent_step')).toHaveLength(2);
    expect(got.at(-1)).toMatchObject({ event: 'final', data: { text: 'Here is your answer.' } });
    expect(engine.calls.length).toBe(before); // nothing is asked again
    expect(turnEvents(user)).toHaveLength(1);
  });

  it('Stop ends it, settles what was spent and keeps nothing; a stranger’s Stop does nothing', async () => {
    const user = freshUser();
    const runId = newRunId();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
    await openThenCut('/api/chat/stream', ask('Look up the tides for me', { runId }), user, probe.started.promise, V2);
    expect(await (await call(freshUser(), `/api/chat/turns/${runId}/stop`)).json()).toEqual({ stopped: false });
    expect(probe.signals[0]?.aborted).toBe(false);

    expect(await (await call(user, `/api/chat/turns/${runId}/stop`)).json()).toEqual({ stopped: true });
    const ev = await settledTurn(user);
    expect(probe.signals[0]?.aborted).toBe(true);
    expect(ev.costUsd).toBeCloseTo(0.004, 9);
    expect(engine.calls).toHaveLength(1);
    expect((await call(user, `/api/chat/turns/${runId}/resume`)).status).toBe(404);
  });

  it('a restart: a turn nobody is connected to is waited for, then stopped, and what it spent is settled', async () => {
    const user = freshUser();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
    await openThenCut('/api/chat/stream', ask('Look up the tides for me', { runId: newRunId() }), user, probe.started.promise, V2);
    expect(turnEvents(user)[0].status).toBe('RESERVED');
    await drainTurns(20);
    expect(probe.signals[0]?.aborted).toBe(true);
    expect(turnEvents(user)[0]).toMatchObject({ status: 'SETTLED' });
    expect(turnEvents(user)[0].costUsd).toBeCloseTo(0.004, 9);
    expect(engine.calls).toHaveLength(1);
  });

  it('a Stop that overtakes the turn it is for: the turn starts nothing', async () => {
    const user = freshUser();
    const runId = newRunId();
    await call(user, `/api/chat/turns/${runId}/stop`);
    await (await call(user, '/api/chat/stream', ask('Look up the tides for me', { runId }))).text();
    expect(engine.calls).toHaveLength(0);
    expect((await settledTurn(user)).status).toBe('RELEASED');
  });

  it('the same turn sent again still ends the run that was left behind', async () => {
    const user = freshUser();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
    await openThenCut('/api/chat/stream', ask('Look up the tides for me', { runId: newRunId(), turnId: 'turn-t' }), user, probe.started.promise, V2);
    engine.script = [{ costUsd: 0.006 }];
    await (await call(user, '/api/chat/stream', ask('Look up the tides for me', { runId: newRunId(), turnId: 'turn-t' }))).text();
    expect(probe.signals[0]?.aborted).toBe(true);
    for (let i = 0; i < 200 && turnEvents(user).some((e) => e.status === 'RESERVED'); i += 1) await new Promise((r) => setTimeout(r, 15));
    expect(turnEvents(user).map((e) => e.costUsd).sort()).toEqual([0.004, 0.006]);
  });

  it('without the version 2 header a run id changes nothing: the turn ends with its connection', async () => {
    const user = freshUser();
    const runId = newRunId();
    probe.started = deferred();
    engine.script = [{ toolCall: true, costUsd: 0.004 }, { costUsd: 0.5 }];
    await openThenCut('/api/chat/stream', ask('Look up the tides for me', { runId }), user, probe.started.promise);
    await settledTurn(user);
    expect(probe.signals[0]?.aborted).toBe(true);
    expect((await call(user, `/api/chat/turns/${runId}/resume`)).status).toBe(404);
  });

  it('the agent team is kept the same way, with its plan', async () => {
    const user = freshUser();
    const runId = newRunId();
    const started = deferred();
    const finish = deferred();
    engine.swarm.mockImplementation(async (params: { onProgress?: (t: unknown) => void; onDelta?: (d: { content: string }) => void }) => {
      params.onProgress?.({ goal: 'g', agents: [{ id: 'a', status: 'pending' }] });
      params.onProgress?.({ goal: 'g', agents: [{ id: 'a', status: 'running' }] });
      started.resolve();
      await finish.promise;
      params.onDelta?.({ content: 'Two are light, one is not.' });
      return { text: 'Two are light, one is not.', model: 'vendor/pricey', artifacts: [], usage: { totalTokens: 340, providerCostUsd: 0.006 }, finishReason: 'stop', trace: { goal: 'g', agents: [] } };
    });
    await openThenCut('/api/chat/swarm', { messages: [{ role: 'user', content: 'Compare three laptops' }], model: 'vendor/pricey', source: 'openrouter', runId }, user, started.promise, V2);
    const resumed = call(user, `/api/chat/turns/${runId}/resume`).then((r) => r.text());
    await new Promise((r) => setTimeout(r, 40));
    finish.resolve();
    const got = events(await resumed);
    expect(got.filter((e) => e.event === 'trace')).toEqual([{ event: 'trace', data: { goal: 'g', agents: [{ id: 'a', status: 'running' }] } }]);
    expect(got.at(-1)).toMatchObject({ event: 'final', data: { text: 'Two are light, one is not.', finishReason: 'stop' } });
    expect((await settledTurn(user)).costUsd).toBeCloseTo(0.006, 9);
  });
});
