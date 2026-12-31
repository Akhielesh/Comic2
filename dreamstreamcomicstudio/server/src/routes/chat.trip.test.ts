// @vitest-environment node
// A trip turn over real HTTP: the planner on the table with the right models behind it, its board drawn while it fills,
// the trip on the board as the starting point of a change, the hold, and /trip as an ordinary message. Real routes and
// chat engine; the trip engine, the provider and the budget database are fakes. No network.
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TripRun, TripRunDeps } from '../ai/trip/contract.js';
import { sampleTripBoard } from '../../../shared/trip/sample.js';

vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseAdmin: () => {
    throw new Error('no database in tests');
  }
}));
vi.mock('../services/mcpRegistry.js', () => ({ enabledMcpConfigs: async () => [] }));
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
vi.mock('../connectors/store.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('../connectors/store.js')>()), listConnections: async () => [] }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const model = (id: string, input: number, output: number) => ({
    id,
    name: id,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools'],
    capabilities: { vision: false },
    costClass: input ? 'paid' : 'free_verified',
    pricing: { promptPerToken: input, completionPerToken: output, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...(await importOriginal<typeof import('../services/modelCatalog.js')>()),
    getCatalog: async () => ({
      models: [model('vendor/pricey', 0.00001, 0.00001), model('openai/gpt-4o-mini', 0.0000001, 0.0000004), model('vendor/small:free', 0, 0)],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});
vi.mock('../ai/autoRouter.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/autoRouter.js')>()),
  pickTextModel: async () => 'vendor/small:free',
  pickTextModelChain: async () => ['vendor/small:free'],
  pickSmartChatModel: async () => 'vendor/pricey'
}));

const trip = vi.hoisted(() => ({ run: undefined as unknown as (args: Record<string, unknown>, deps: TripRunDeps) => Promise<TripRun>, calls: [] as { args: Record<string, unknown>; deps: TripRunDeps }[] }));
vi.mock('../ai/trip/engine.js', () => ({
  runTrip: (args: Record<string, unknown>, deps: TripRunDeps) => {
    trip.calls.push({ args, deps });
    return trip.run(args, deps);
  }
}));

type Step = { tools?: [string, unknown][]; text?: string };
type Sent = { model: string; messages: { role: string; content: string }[]; offered: string[]; extra: Record<string, unknown> };
const engine = vi.hoisted(() => ({ script: [] as Step[], asked: [] as Sent[] }));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  type Asked = { model: string; messages: Sent['messages']; tools?: { function: { name: string } }[] } & Record<string, unknown>;
  const run = async (req: Asked, onDelta?: (d: { content?: string }) => void) => {
    const { model, messages, tools, ...extra } = req;
    engine.asked.push({ model, messages: [...messages], offered: (tools ?? []).map((t) => t.function.name), extra });
    const usage = { promptTokens: 100, candidatesTokens: 20, totalTokens: 120, costUsd: model.endsWith(':free') ? 0 : 0.001 };
    // The planner's own small questions are not part of the script.
    if (messages.some((m) => String(m.content).includes('PAGES'))) return { text: '{"items":[]}', model, usage };
    const step = engine.script.shift() ?? { text: 'Here is your answer.' };
    if (step.tools) return { text: '', model, usage, toolCalls: step.tools.map(([name, args], i) => ({ id: `c${i}`, name, arguments: JSON.stringify(args) })) };
    onDelta?.({ content: step.text });
    return { text: step.text ?? '', model, usage };
  };
  const provider = { id: 'openrouter', generateText: run, generateTextStream: (r: Asked, _c: unknown, d: (x: { content?: string }) => void) => run(r, d), listModels: async () => [] };
  return { ...(await importOriginal<typeof import('../ai/gateway.js')>()), getProvider: () => provider };
});

const ledger = vi.hoisted(() => ({ recordUnreservedHelperUsage: vi.fn(), reserveUsageTokens: vi.fn(), settleReservation: vi.fn(), releaseReservation: vi.fn(), getBillingSummary: vi.fn() }));
vi.mock('../services/billingLedger.js', () => ledger);
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: vi.fn(async () => false) }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: vi.fn(async () => []) }));

const allowance = await import('../services/platformAllowance.js');
const { chatRouter, tripHoldUsd } = await import('./chat.js');
const { recipesRouter } = await import('./recipes.js');
const { errorHandler } = await import('../middleware/errors.js');
const { TRIP_CALL_INPUT_TOKENS, TRIP_CALL_OUTPUT_TOKENS, TRIP_MODEL_CALLS } = await import('../ai/trip/planTripTool.js');

/** What the budget lets through: every plan, or only one that can cost nothing. */
let allow: 'all' | 'free' = 'all';
const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: 'user-1', email: 'tester@example.com' };
  r.apiKeys = { providerKeys: { openrouter: { key: 'k-platform', byok: false } } };
  next();
});
app.use('/api/chat', chatRouter);
app.use('/api/recipes', recipesRouter);
app.use(errorHandler);

let server: Server;
let base = '';
// The other tools' network, faked: only this test's own server answers.
const realFetch = globalThis.fetch;
beforeAll(async () => {
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = (async (url: string, init?: RequestInit) => (String(url).startsWith(base) ? realFetch(url, init) : new Response('{}', { status: 503 }))) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

const PLAN: Step = { tools: [['plan_trip', { stops: ['Lisbon, Portugal'] }]] };
beforeEach(() => {
  allow = 'all';
  engine.script = [];
  engine.asked = [];
  trip.calls = [];
  trip.run = async (_args, deps) => {
    await deps.ask('Copy the facts.', 'PAGES', 900);
    return { ok: true, board: sampleTripBoard(), digest: 'Cheapest: $512 in March [f1].' };
  };
  allowance.__resetPlatformAllowance();
  allowance.__setMeteringEnabledForTests(true);
  allowance.setUsageBudgetRpc({
    tryReserve: async (input: { estimateUsd?: number; amountUsd?: number }) => {
      const allowed = allow === 'all' || JSON.stringify(input).includes('"holdUsd":0') || Object.values(input).some((v) => v === 0);
      return { governed: true, allowed, pct_used: allowed ? 1 : 100, pct_left: allowed ? 99 : 0 };
    },
    status: async () => ({ governed: true, budget_usd: 10, spent_usd: 0, inflight_usd: 0 }),
    adminList: async () => []
  } as unknown as Parameters<typeof allowance.setUsageBudgetRpc>[0]);
  ledger.reserveUsageTokens.mockReset().mockImplementation(async (input: { reservationId?: string; estimate: unknown; governed?: boolean }) => ({
    allowed: true,
    reservation: { reservationId: input.reservationId ?? 'res', byokBypass: false, estimated: input.estimate, usage: {}, governed: input.governed === true }
  }));
  ledger.settleReservation.mockReset().mockResolvedValue({ actualCt: 0, billableUsd: 0, providerCostUsd: 0.001, reservationReleased: true });
  ledger.releaseReservation.mockReset().mockResolvedValue(undefined);
});

type Event = { event: string; data: any };
const post = async (path: string, body: unknown, headers: Record<string, string> = {}): Promise<Event[]> => {
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'X-Chat-Stream': '2', ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  if (!text.includes('event: ')) return [{ event: 'json', data: { status: res.status, ...JSON.parse(text) } }];
  return text.split('\n\n').filter((b) => b.startsWith('event: ')).map((b) => ({ event: b.split('\n')[0].slice(7), data: JSON.parse(b.split('\n')[1].slice(6)) }));
};
const users = (...texts: string[]) => texts.flatMap((content, i) => [...(i ? [{ role: 'assistant', content: 'Sure.' }] : []), { role: 'user', content }]);
const turn = (texts: string[], extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
  post('/api/chat/stream', { messages: users(...texts), source: 'openrouter', model: 'vendor/pricey', mcpServers: [], ...extra }, headers);
const of = (events: Event[], name: string) => events.filter((e) => e.event === name).map((e) => e.data);
const final = (events: Event[]) => events.at(-1)!.data;
/** The model's own calls, without the planner's. */
const chatCalls = () => engine.asked.filter((a) => !a.messages.some((m) => String(m.content).includes('PAGES')));
const plannerCalls = () => engine.asked.filter((a) => a.messages.some((m) => String(m.content).includes('PAGES')));
const contextOf = () => {
  const { tripId, brief } = sampleTripBoard();
  return { tripId, brief };
};

describe('a trip turn', () => {
  it('draws the board while it fills, says what it is doing, and bills what it used', async () => {
    trip.run = async (_args, deps) => {
      deps.onStep?.({ phase: 'start', step: 'trip_flights' });
      deps.onBoard?.({ ...sampleTripBoard(), runId: 'half' });
      await deps.ask('Copy the facts.', 'PAGES', 900);
      deps.onStep?.({ phase: 'end', step: 'trip_flights', ok: true, summary: '6 fares' });
      return { ok: true, board: { ...sampleTripBoard(), runId: 'whole' }, digest: 'Found.' };
    };
    engine.script = [PLAN, { text: 'Lisbon suits you.' }];
    const events = await turn(['Plan a trip to Lisbon']);
    const cards = of(events, 'artifact');
    expect(cards.map((c) => c.artifact.data.runId)).toEqual(['half', 'whole']);
    expect(new Set(cards.map((c) => c.key)).size).toBe(1);
    expect(of(events, 'agent_step').map((s) => `${s.phase} ${s.tool}`)).toEqual(['start plan_trip', 'start trip_flights', 'end trip_flights', 'end plan_trip']);
    expect(final(events)).toMatchObject({ text: 'Lisbon suits you.', artifacts: [{ type: 'trip_board', data: { runId: 'whole' } }] });
    // Two calls of the chat model and one of the planner.
    expect(final(events).usage).toMatchObject({ totalTokens: 360 });
    expect(plannerCalls().map((c) => c.model)).toEqual(['openai/gpt-4o-mini']);
  });

  it('has the planner once, the questions and the narrow tools, the rules, and no second researcher', async () => {
    await turn(['Do a comprehensive deep dive and compare flights and trains to Lisbon, gather everything for a 5 day trip to Portugal']);
    const [first] = chatCalls();
    expect(first.offered.filter((n) => n === 'plan_trip')).toHaveLength(1);
    expect(first.offered).toEqual(expect.arrayContaining(['ask_user', 'find_places', 'get_weather', 'show_map', 'convert_currency']));
    for (const other of ['deep_research', 'delegate_tasks', 'pin_live_board']) expect(first.offered).not.toContain(other);
    expect(JSON.stringify(first.messages.filter((m) => m.role === 'system'))).toContain('TRIP PLANNING');
  });

  it('a bare "yes" about a trip gets the strong model and the planner; about anything else it does not', async () => {
    await turn(['Can you plan a trip to Peru for me?', 'yes'], { model: undefined });
    expect(chatCalls()[0].offered).toContain('plan_trip');
    expect(chatCalls()[0].model).toBe('vendor/pricey');
    engine.asked = [];
    await turn(['How do vaccines work?', 'yes'], { model: undefined });
    expect(chatCalls()[0].offered).not.toContain('plan_trip');
    expect(JSON.stringify(chatCalls()[0].messages)).not.toContain('TRIP PLANNING');
  });

  it('another language is a trip turn too; one nobody here reads gets the planner and the model decides', async () => {
    await turn(['Quiero un viaje a Portugal en mayo para 2 personas'], { model: undefined });
    expect(chatCalls()[0].offered).toEqual(expect.arrayContaining(['plan_trip', 'ask_user', 'find_places']));
    expect(chatCalls()[0].model).toBe('vendor/pricey');
    engine.asked = [];
    await turn(['safari ya siku 5 Zanzibar'], { model: undefined });
    expect(chatCalls()[0].offered.filter((n) => n === 'plan_trip')).toHaveLength(1);
    expect(JSON.stringify(chatCalls()[0].messages)).toContain('TRIP PLANNING, IF THAT IS WHAT THEY WANT');
    engine.asked = [];
    await turn(['Escribe un poema sobre un viaje a París'], { model: undefined });
    expect(chatCalls()[0].offered).not.toContain('plan_trip');
  });

  it('asked and planned in one breath: nothing is planned before the answers', async () => {
    const question = { questions: [{ id: 'when', prompt: 'When do you want to go?', type: 'single', options: [{ label: 'March' }, { label: 'May' }] }] };
    engine.script = [{ tools: [['plan_trip', { stops: ['Peru'] }], ['ask_user', question]] }, { text: 'A few questions first.' }];
    const events = await turn(['Plan a trip to Peru']);
    expect(trip.calls).toHaveLength(0);
    expect(final(events).artifacts.map((a: { type: string }) => a.type)).toEqual(['clarify']);
  });
});

describe('a change to the trip on the board', () => {
  it('starts from that trip, on its dates, and tells the model what it is', async () => {
    engine.script = [{ tools: [['plan_trip', { nights: 7 }]] }];
    await turn(['make it 7 nights'], { trip: { ...contextOf(), when: { start: '2027-05-04', nights: 6 }, picked: ['Casa Alfama'] } });
    expect(trip.calls[0].args).toEqual({ nights: 7 });
    expect(trip.calls[0].deps.base).toMatchObject({ tripId: 'sample-lisbon', brief: { start: '2027-05-04', diet: ['vegetarian', 'eggless'] } });
    const sent = JSON.stringify(chatCalls()[0].messages);
    expect(sent).toContain('CURRENT TRIP');
    expect(sent).toContain('Picked on the board: Casa Alfama');
  });

  it.each(['I forgot to say, my son is allergic to peanuts', 'my mother gets tired quickly', 'we have a baby with us'])('"%s" is a change to that trip', async (said) => {
    await turn([said], { trip: contextOf() });
    expect(chatCalls()[0].offered).toContain('plan_trip');
    expect(JSON.stringify(chatCalls()[0].messages)).toContain('CURRENT TRIP');
  });

  it('a context that is not a trip is as good as none', async () => {
    await turn(['a cheaper hotel'], { trip: { tripId: 'x', brief: { stops: 'everything' } } });
    expect(chatCalls()[0].offered).not.toContain('plan_trip');
    expect(JSON.stringify(chatCalls()[0].messages)).not.toContain('CURRENT TRIP');
  });

  it('a question about something else leaves the trip out of it', async () => {
    await turn(['explain recursion for my exam'], { trip: contextOf() });
    expect(JSON.stringify(chatCalls()[0].messages)).not.toContain('CURRENT TRIP');
  });
});

describe('what it may cost', () => {
  const tokens = [TRIP_MODEL_CALLS * TRIP_CALL_INPUT_TOKENS, TRIP_MODEL_CALLS * TRIP_CALL_OUTPUT_TOKENS];
  const heldFor = () => ledger.reserveUsageTokens.mock.calls.map(([input]) => input.metadata ?? input.seed?.metadata ?? {});

  it('the hold covers every call one plan may make, and a turn without the planner holds nothing for it', async () => {
    await turn(['Plan a trip to Lisbon']);
    const usd = tokens[0] * 0.0000001 + tokens[1] * 0.0000004;
    expect(JSON.stringify(heldFor())).toContain(`"tripHoldUsd":${Number(usd.toFixed(6))}`);
    ledger.reserveUsageTokens.mockClear();
    await turn(['Explain how transformers work']);
    expect(JSON.stringify(heldFor())).not.toContain('tripHoldUsd');
  });

  it('free models only: the planner plans with them, and nothing is held for it', async () => {
    engine.script = [PLAN];
    await turn(['Plan a trip to Lisbon'], { model: undefined }, { 'X-Free-Only': 'true' });
    expect(trip.calls).toHaveLength(1);
    expect(plannerCalls()).toHaveLength(1);
    expect(engine.asked.map((a) => a.model)).toEqual(engine.asked.map(() => 'vendor/small:free'));
    expect(JSON.stringify(heldFor())).not.toContain('tripHoldUsd');
  });

  it('the usage has run out: the same turn on free models still plans the trip', async () => {
    allow = 'free';
    engine.script = [PLAN];
    const events = await turn(['Plan a trip to Lisbon']);
    expect(trip.calls).toHaveLength(1);
    expect(engine.asked.map((a) => a.model)).toEqual(engine.asked.map(() => 'vendor/small:free'));
    expect(plannerCalls()[0].extra.fallbackModel).toBeUndefined();
    expect(final(events).artifacts.map((a: { type: string }) => a.type)).toEqual(['trip_board']);
  });

  it('a connected account and free models only: the picked model reads the pages, and it is held for', async () => {
    const make = () => null as never;
    const p = { resolved: { provider: 'openrouter', apiKey: 'k' }, model: 'vendor/pricey', planTrip: { models: { model: 'vendor/pricey', noPaidRetry: true }, make } };
    expect(await tripHoldUsd(p as never)).toBeUndefined();
    expect(await tripHoldUsd({ ...p, connectorPrivacy: { connectorData: true } } as never)).toBeCloseTo((tokens[0] + tokens[1]) * 0.00001, 6);
  });
});

describe('/trip', () => {
  const run = (values: Record<string, unknown>, extra: Record<string, unknown> = {}, headers?: Record<string, string>) =>
    post('/api/recipes/run', { recipeId: 'travel-planner', values, messages: [{ role: 'user', content: 'Run recipe travel-planner' }], source: 'openrouter', model: 'vendor/pricey', ...extra }, headers);

  it('is a chat message with the planner, the live board and only what was filled in', async () => {
    engine.script = [PLAN, { text: 'Lisbon suits you.' }];
    const events = await run({ destination: 'Lisbon', days: '5' });
    const [first] = chatCalls();
    expect(first.messages.at(-1)).toMatchObject({ role: 'user', content: 'Plan a trip to Lisbon for 5 days.' });
    expect(JSON.stringify(first.messages)).not.toMatch(/Run recipe|mid-range|balanced/);
    expect(first.offered).toEqual(expect.arrayContaining(['plan_trip', 'ask_user']));
    expect(of(events, 'artifact').map((c) => c.artifact.type)).toEqual(['trip_board']);
    expect(final(events)).toMatchObject({ text: 'Lisbon suits you.', artifacts: [{ type: 'trip_board' }] });
    expect(ledger.settleReservation).toHaveBeenCalledOnce();
  });

  it('keeps what was said before it, and an older page gets its stream too', async () => {
    const messages = [...users('We are both vegan', 'x').slice(0, 2), { role: 'user', content: '/trip Lisbon' }];
    const events = await run({ destination: 'Lisbon' }, { messages }, { 'X-Chat-Stream': '1' });
    expect(JSON.stringify(chatCalls()[0].messages)).toContain('We are both vegan');
    expect(events.map((e) => e.event)).toEqual(['meta', 'delta', 'final']);
  });

  it('without a place it asks for one, and nothing runs', async () => {
    const events = await run({});
    expect(events.at(-1)).toMatchObject({ event: 'refused', data: { status: 422, body: { error: { code: 'RECIPE_MISSING_PARAMS', missing: ['destination'] } } } });
    expect(engine.asked).toHaveLength(0);
    expect(ledger.reserveUsageTokens).not.toHaveBeenCalled();
  });
});
