// @vitest-environment node
// What a chat turn puts on the table, over real HTTP: a short reply keeps the tools of what it answers, a picture asked
// for in words gets a way to be drawn, an account that is not linked gets its Connect button, and a turn that may not
// read linked accounts cannot open them by name either. Real route and chat engine; the provider, the catalog and the
// ledger are fakes. No network.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import type { CapabilityState } from '../ai/capability/abilities.js';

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
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => ({ ...(await importOriginal<object>()), buildMcpTools: async () => [] }));
vi.mock('../services/userMemory.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/userMemory.js')>()),
  buildUserMemoryBlock: async () => null,
  rememberUserMemories: async () => undefined
}));
const accounts = vi.hoisted(() => ({ linked: [] as string[] }));
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => accounts.linked.map((connector_id) => ({ connector_id, status: 'connected' })),
  getActiveConnection: async () => null
}));
vi.mock('../connectors/oauth.js', async (importOriginal) => ({ ...(await importOriginal<object>()), isGoogleOAuthConfigured: () => true }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const model = (id: string, contextLength: number, price = 0.00001) => ({
    id, name: id, contextLength, supportsImageOutput: false, outputModalities: ['text'], inputModalities: ['text'], supportedParameters: ['tools'],
    capabilities: { vision: false }, costClass: price ? 'paid' : 'free_verified',
    pricing: { promptPerToken: price, completionPerToken: price, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...(await importOriginal<typeof import('../services/modelCatalog.js')>()),
    getCatalog: async () => ({
      models: [model('vendor/roomy', 200_000), model('vendor/tiny', 16_000), model('vendor/small:free', 128_000, 0), model('openai/gpt-4o-mini', 128_000)],
      fetchedAt: Date.now(),
      degraded: false
    })
  };
});

type Asked = { model: string; messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] };
type Said = { text?: string; toolCalls?: { id: string; name: string; arguments: string }[] };
const engine = vi.hoisted(() => ({ asked: [] as Asked[], script: [] as Said[] }));
vi.mock('../ai/gateway.js', async (importOriginal) => {
  const run = (req: Asked, onDelta?: (d: { content?: string }) => void) => {
    engine.asked.push(JSON.parse(JSON.stringify({ model: req.model, messages: req.messages, tools: req.tools })));
    const said = engine.script.shift() ?? { text: 'Here is your answer.' };
    if (said.text) onDelta?.({ content: said.text });
    return { text: '', ...said, model: req.model, usage: { promptTokens: 5_000, completionTokens: 20, totalTokens: 5_020, costUsd: 0.001 } };
  };
  const provider = {
    id: 'openrouter',
    generateText: async (req: Asked) => run(req),
    generateTextStream: async (req: Asked, _c: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta),
    generateImage: async () => {
      throw new Error('no image calls');
    },
    listModels: async () => []
  };
  return { ...(await importOriginal<typeof import('../ai/gateway.js')>()), getProvider: () => provider };
});
vi.mock('../services/billingLedger.js', () => ({
  recordUnreservedHelperUsage: vi.fn(),
  reserveUsageTokens: vi.fn(async (input: { reservationId?: string; estimate: unknown }) => ({
    allowed: true, reservation: { reservationId: input.reservationId ?? 'res', byokBypass: false, estimated: input.estimate, usage: {}, governed: false }
  })),
  settleReservation: vi.fn(async () => ({ actualCt: 0, billableUsd: 0, providerCostUsd: 0.001, reservationReleased: true })),
  releaseReservation: vi.fn(async () => undefined),
  getBillingSummary: vi.fn()
}));
vi.mock('../middleware/accountKeys.js', () => ({ hasAccountKeyFor: vi.fn(async () => false) }));
vi.mock('../services/rbac.js', () => ({ isBootstrapAdminEmail: () => false, getUserRoles: vi.fn(async () => []) }));

const allowance = await import('../services/platformAllowance.js');
const { chatRouter, preparedInputTokens } = await import('./chat.js');
const { errorHandler } = await import('../middleware/errors.js');
const { __resetTextModelHealth } = await import('../ai/textModelHealth.js');

const app = express();
app.use(express.json({ limit: '10mb' }));
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  r.user = { id: 'user-1', email: 'tester@example.com' };
  r.apiKeys = { providerKeys: { openrouter: { key: 'test-key', byok: false } } };
  next();
});
app.use('/api/chat', chatRouter);
app.use(errorHandler);
let server: Server;
let base = '';
beforeAll(async () => {
  allowance.__setMeteringEnabledForTests(false);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  allowance.__setMeteringEnabledForTests(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
beforeEach(() => {
  engine.asked = [];
  engine.script = [];
  accounts.linked = [];
  __resetTextModelHealth();
});

type Message = { role: string; content: string };
const ask = async (messages: Message[] | string, over: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ model: 'vendor/roomy', source: 'openrouter', messages: typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages, ...over })
  });
  return { status: res.status, json: (await res.json()) as { text: string; artifacts?: { type: string; data: any }[]; notices?: { message: string }[] } };
};
const offered = (n = 0) => (engine.asked[n].tools ?? []).map((t) => t.function.name);
const system = (n = 0) => String(engine.asked[n].messages[0].content);
const opens = (...names: string[]): Said => ({ toolCalls: [{ id: 'c1', name: 'open_toolbox', arguments: JSON.stringify({ names }) }] });
const nextSteps = (r: Awaited<ReturnType<typeof ask>>) => (r.json.artifacts ?? []).filter((a) => a.type === 'next_routes').map((a) => a.data);

describe('a short reply keeps what it answers', () => {
  it.each([
    ['get_weather', 'What is the weather in Oslo?', 'I can check the forecast for the week. Shall I?', 'yes please'],
    ['convert_currency', 'Convert 200 dollars to yen', 'Do you want today\u2019s rate?', 'Yes, do it'],
    ['offer_picture', 'Draw a harbour at dawn', 'In ink or in colour?', 'colour, go ahead']
  ])('%s stays on the table', async (tool, first, answer, reply) => {
    await ask([{ role: 'user', content: first }, { role: 'assistant', content: answer }, { role: 'user', content: reply }]);
    expect(offered()).toContain(tool);
  });

  it('a new question brings its own tools and not the old ones', async () => {
    await ask([{ role: 'user', content: 'Convert 200 dollars to yen' }, { role: 'assistant', content: 'That is about 30,000 yen.' }, { role: 'user', content: 'Find me a good recipe for lentil soup' }]);
    expect(offered()).not.toContain('convert_currency');
  });
});

describe('what is on the table', () => {
  it('a short menu with search, reading a page and the toolbox; the map says the rest exists', async () => {
    await ask('Compare the history of two old lighthouses');
    expect(offered()).toEqual(expect.arrayContaining(['web_search', 'read_url', 'open_toolbox']));
    expect(offered().length).toBeLessThanOrEqual(18);
    expect(system()).toContain('open_toolbox');
  });

  it('small talk gets neither the map nor the toolbox', async () => {
    await ask('thanks!');
    expect(offered()).not.toContain('open_toolbox');
    expect(system()).not.toContain('open_toolbox');
  });

  it('a tool that was not offered is opened by name and is there for the next call', async () => {
    engine.script = [opens('country_info'), { text: 'Done.' }];
    await ask('Compare the history of two old lighthouses');
    expect(offered(0)).not.toContain('country_info');
    expect(offered(1)).toContain('country_info');
  });

  it('a picture asked for in words is offered with its draw button, and never drawn on the shared key', async () => {
    engine.script = [{ toolCalls: [{ id: 'c1', name: 'offer_picture', arguments: JSON.stringify({ prompt: 'A fox in the snow, ink and wash' }) }] }, { text: 'Here it is, ready to draw.' }];
    const r = await ask('Draw a fox in the snow');
    expect(offered()).toContain('offer_picture');
    expect(offered()).not.toContain('generate_image');
    expect(nextSteps(r)).toMatchObject([{ routes: [{ kind: 'draw_picture', prompt: 'A fox in the snow, ink and wash' }] }]);
  });
});

describe('accounts', () => {
  const CALENDAR = 'What is on my calendar tomorrow?';

  it('one that is not linked takes no place on the menu and yields a card with a Connect button and the question', async () => {
    engine.script = [{ text: 'Your calendar is not linked yet; the button below links it.' }];
    const r = await ask(CALENDAR);
    expect(offered().filter((n) => n.startsWith('calendar_'))).toEqual([]);
    expect(nextSteps(r)).toMatchObject([{ title: 'Connect Google Calendar', ask: CALENDAR, routes: [{ kind: 'connect', connectorId: 'google_calendar' }] }]);
  });

  it('one that is linked is read, and nothing is offered to connect', async () => {
    accounts.linked = ['google_calendar'];
    const r = await ask(CALENDAR);
    expect(offered()).toContain('calendar_agenda');
    expect(nextSteps(r)).toEqual([]);
  });

  it('a free turn cannot open a linked account by name', async () => {
    accounts.linked = ['gmail', 'google_calendar'];
    engine.script = [opens('calendar_agenda', 'gmail_search'), { text: 'Your accounts are kept out of this reply.' }];
    await ask(CALENDAR, { model: 'vendor/small:free' });
    expect(engine.asked[0].model).toBe('vendor/small:free');
    for (const n of [0, 1]) expect(offered(n).filter((name) => /^(?:gmail|calendar|drive|sheets)_/.test(name))).toEqual([]);
    expect(String(engine.asked[1].messages.at(-1)!.content)).toContain('kept out of this reply');
    expect(system()).toContain('CONNECTED ACCOUNTS ARE OFF FOR THIS REPLY');
  });
});

describe('what a turn holds', () => {
  it('counts the map, the toolbox and the server notes that ride on every call', () => {
    const base = { messages: [{ role: 'user' as const, content: 'Weather in Oslo' }] };
    const state: CapabilityState = {
      signedIn: true, withheld: false, linked: [], connectable: ['gmail'], readsAccounts: true, picture: 'offer', boards: true, drafts: false, design3d: false
    };
    const plain = preparedInputTokens(base);
    const withMap = preparedInputTokens({ ...base, capability: { state } });
    expect(withMap).toBeGreaterThan(plain + 100);
    expect(preparedInputTokens({ ...base, serverNote: 'x'.repeat(4_000) })).toBeGreaterThanOrEqual(plain + 1_000);
  });
});
