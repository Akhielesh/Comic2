// @vitest-environment node
// code-chat-assistant-dollars: the floating assistant was handed a CT-to-dollar rate, the account's CT balance and a
// comic's USD cost, so its own "Tokens & limits" chip could answer "about $4.50" to someone on DreamStream's included
// usage. Now a governed account (everyone a usage limit applies to, an unreadable status included) gives the model
// only the percent left the usage meter shows, and the system prompt tells it never to state money. Admins, exempt
// accounts and metering off keep the CT figures. Harness: the real route, account summary, sanitizer, prompt builder
// and allowance module over an in-memory budget and fake billing; only the model provider is fake (no paid call).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import type { ChatMessage } from '../ai/providers/types.js';

const db = vi.hoisted(() => ({
  roleAdmins: [] as { role: string; is_active: boolean }[],
  billing: null as null | { plan: { id: string }; usage: { dailyRemainingCt: number; dailyGuardrailCt?: number; dailyResetAt?: string }; wallet: { availableCt: number } } | Error,
  calls: [] as ChatMessage[][]
}));

vi.mock('../services/supabase.js', () => {
  const chain = (table: string): Record<string, unknown> => {
    const c: Record<string, unknown> = {
      select: () => c,
      eq: () => c,
      maybeSingle: async () => ({ data: table === 'profiles' ? { username: 'synthetic-reader' } : null }),
      then: (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(table === 'user_roles' ? { data: db.roleAdmins, error: null } : { data: null }).then(resolve, reject)
    };
    return c;
  };
  return { supabase: { from: chain }, getSupabaseAdmin: () => ({ from: chain }) };
});
vi.mock('../services/billingLedger.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/billingLedger.js')>()),
  getBillingSummary: vi.fn(async () => {
    if (db.billing instanceof Error) throw db.billing;
    return db.billing;
  })
}));
vi.mock('../ai/autoRouter.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/autoRouter.js')>()),
  pickTextModel: async () => 'synthetic/free-model:free'
}));
vi.mock('../ai/gateway.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/gateway.js')>()),
  getProvider: () => ({
    generateText: async (request: { messages: ChatMessage[] }) => {
      db.calls.push(request.messages);
      return { text: 'You have about 55% of your usage left.', model: 'synthetic/free-model:free', usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 } };
    }
  })
}));
vi.mock('../services/usageEnforcer.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/usageEnforcer.js')>()),
  reserveForOperation: async () => null,
  settleReservedOperation: async () => null,
  releaseReservedOperation: async () => undefined
}));

const allowance = await import('../services/platformAllowance.js');
const { assistantRouter, resolveSafeAccountSummary } = await import('./assistant.js');
const { assistantLimits, clearAssistantLimitBuckets } = await import('../middleware/assistantLimits.js');
const { buildAssistantMessages, ASSISTANT_MONEY_RULE } = await import('../ai/assistant.js');
const { PUBLIC_FAQ_ENTRIES } = await import('../ai/assistantKnowledge.js');

/** The budget database: governed with $4 of $10 used, unless a test changes it. */
const budget = { row: { governed: true, budget_usd: 10, spent_usd: 4.5, inflight_usd: 0, period: 'lifetime' } as Record<string, unknown> | Error };
allowance.setUsageBudgetRpc({
  tryReserve: async () => ({ governed: true, allowed: true }),
  status: async () => {
    if (budget.row instanceof Error) throw budget.row;
    return budget.row;
  },
  adminList: async () => []
});

const WALLET = {
  plan: { id: 'free' },
  usage: { dailyRemainingCt: 12_345, dailyGuardrailCt: 50_000, dailyResetAt: '2030-01-02T00:00:00.000Z' },
  wallet: { availableCt: 45_000 }
};
/** What the browser sends with "Include my workspace summaries" ticked (an older tab included a comic's USD cost). */
const BROWSER_CONTEXT = {
  view: 'dashboard',
  reportSummary: { cost: { currency: 'USD', totalCost: 0.83, estimatedArtifacts: 4 }, aiUsage: { totalArtifacts: 4 } },
  projectSnapshot: { name: 'Synthetic comic', costSummary: { totalCost: 0.83 }, pricingConfig: { currency: 'USD' } },
  appSnapshot: { totalProjects: 2, walletCt: 45_000 }
};

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const r = req as unknown as Record<string, unknown>;
  const user = req.header('x-test-user');
  if (user) r.user = { id: user, email: `${user}@example.test` };
  r.apiKeys = { openRouterKey: 'sk-platform-test', providerKeys: { openrouter: { key: 'sk-platform-test', byok: false } } };
  next();
});
// The production mount order (server/src/index.ts): the assistant limits run before the route.
app.use('/api/assistant', assistantLimits, assistantRouter);

let server: Server;
let base = '';
beforeAll(async () => {
  allowance.__setMeteringEnabledForTests(true);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  allowance.__setMeteringEnabledForTests(null);
  allowance.setUsageBudgetRpc(null);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

let userSeq = 0;
beforeEach(() => {
  db.roleAdmins = [];
  db.billing = WALLET;
  db.calls = [];
  budget.row = { governed: true, budget_usd: 10, spent_usd: 4.5, inflight_usd: 0, period: 'lifetime' };
  clearAssistantLimitBuckets();
});
/** A fresh user per test: the allowance and admin lookups are cached per user for a minute. */
const nextUser = () => `synthetic-user-${++userSeq}`;

const ask = async (user: string | null, message = 'How do tokens, plans, and usage limits work on my account?') => {
  const res = await fetch(`${base}/api/assistant/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
    body: JSON.stringify({ message, history: [], context: BROWSER_CONTEXT })
  });
  expect(res.status).toBe(200);
  expect(db.calls).toHaveLength(1);
  const [system, contextMessage] = db.calls[0];
  return { system: String(system.content), context: String(contextMessage.content), all: db.calls[0].map((m) => String(m.content)).join('\n') };
};

/** Anything that reads as money or a CT balance. */
const MONEY = /\$|\bUSD\b|totalCost|availableCt|dailyRemainingCt|45,?000|12,?345|50,?000|0\.83/i;

describe('the governed assistant hears percent, never money', () => {
  it("the product's own 'Tokens & limits' question: no $, USD or CT balance anywhere in what the model is sent", async () => {
    const { system, context, all } = await ask(nextUser());
    expect(all).not.toMatch(MONEY);
    expect(system).toContain(ASSISTANT_MONEY_RULE);
    // The percent the usage meter shows (4.5 of 10 used: 55% left), and nothing else about the allowance.
    const sent = JSON.parse(context.slice(context.indexOf('{')));
    expect(sent.account).toMatchObject({ governed: true, allowance: { pctLeft: 55, left: '55%', exhausted: false, resetsAt: null } });
    expect(sent.account.usage).toEqual({ isPremium: false });
    expect(sent.reportSummary).toEqual({ aiUsage: { totalArtifacts: 4 } });
    expect(sent.projectSnapshot).toEqual({ name: 'Synthetic comic' });
    expect(sent.appSnapshot).toEqual({ totalProjects: 2 });
  });

  it('an unreadable usage status stays governed (no CT, no percent invented), and so does a guest', async () => {
    budget.row = new Error('budget database down');
    const unreadable = await ask(nextUser());
    expect(unreadable.all).not.toMatch(MONEY);
    expect(unreadable.system).toContain(ASSISTANT_MONEY_RULE);
    const sent = JSON.parse(unreadable.context.slice(unreadable.context.indexOf('{')));
    expect(sent.account.governed).toBe(true);
    expect(sent.account).not.toHaveProperty('allowance');

    db.calls = [];
    const guest = await ask(null);
    expect(guest.all).not.toMatch(MONEY);
    expect(guest.system).toContain(ASSISTANT_MONEY_RULE);
  });

  it('a monthly allowance passes its reset time; a used-up one says so', async () => {
    budget.row = { governed: true, budget_usd: 10, spent_usd: 10, inflight_usd: 0, period: 'monthly' };
    const out = await resolveSafeAccountSummary({ id: nextUser(), email: 'reader@example.test' });
    expect(out.governed).toBe(true);
    expect(out.allowance).toMatchObject({ pctLeft: 0, exhausted: true });
    expect(out.allowance?.resetsAt).toMatch(/^\d{4}-\d{2}-01T00:00:00/);
    expect(JSON.stringify(out)).not.toMatch(MONEY);
  });

  // The meter floors the percent, shows "<1%" for a sliver and "0%" once used up; the model hears the same figure,
  // never the status's decimal ("55.5%") or a sliver left on a used-up allowance ("0.4% left" beside "Usage used up").
  it('the assistant hears the figure the usage meter shows', async () => {
    budget.row = { governed: true, budget_usd: 10, spent_usd: 9.96, inflight_usd: 0, pct_used: 99.6, exhausted: true, period: 'lifetime' };
    expect((await resolveSafeAccountSummary({ id: nextUser() })).allowance).toEqual({ pctLeft: 0, left: '0%', exhausted: true, resetsAt: null });
    budget.row = { governed: true, budget_usd: 10, spent_usd: 4.45, inflight_usd: 0, period: 'lifetime' };
    expect((await resolveSafeAccountSummary({ id: nextUser() })).allowance).toMatchObject({ pctLeft: 55, left: '55%', exhausted: false });
    budget.row = { governed: true, budget_usd: 10, spent_usd: 9.96, inflight_usd: 0, period: 'lifetime' };
    expect((await resolveSafeAccountSummary({ id: nextUser() })).allowance).toMatchObject({ pctLeft: 0, left: '<1%', exhausted: false });
  });

  it('a governed account on its own keys stays governed (its platform-funded calls still use the allowance)', async () => {
    db.billing = { ...WALLET, plan: { id: 'pro' } };
    const out = await resolveSafeAccountSummary({ id: nextUser(), email: 'own-key@example.test' });
    expect(out).toMatchObject({ governed: true, planTier: 'pro', usage: { isPremium: true } });
    expect(out.usage).not.toHaveProperty('availableCt');
  });
});

// The panel's own footer: the assistant limits read the CT wallet (remaining = min(daily guardrail left, wallet)) and the
// panel showed it as "45000/50000 left" to a governed person — the same money as "$4.50", in the UI instead of the reply.
describe('what the browser receives about the assistant limit', () => {
  const post = (user: string | null) => fetch(`${base}/api/assistant/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) },
    body: JSON.stringify({ message: 'How much of my usage is left?', history: [], context: { view: 'dashboard' } })
  });
  const limitHeaders = (res: Response) => ({ limit: res.headers.get('x-assistant-limit'), remaining: res.headers.get('x-assistant-remaining') });

  it('a governed account gets no CT figure in the body or the headers (scope and reset only)', async () => {
    const res = await post(nextUser());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.limitInfo).toMatchObject({ scope: 'free', by: 'user' });
    expect(body.limitInfo).not.toHaveProperty('limit');
    expect(body.limitInfo).not.toHaveProperty('remaining');
    expect(JSON.stringify(body)).not.toMatch(MONEY);
    expect(limitHeaders(res)).toEqual({ limit: null, remaining: null });
    expect(res.headers.get('x-assistant-limit-scope')).toBe('free');
  });

  it('an account below the assistant minimum is refused in words, with no CT figure', async () => {
    db.billing = { ...WALLET, usage: { ...WALLET.usage, dailyRemainingCt: 80 } };
    const res = await post(nextUser());
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.error.code).toBe('ASSISTANT_TOKEN_LIMIT_REACHED');
    expect(body.error.message).not.toMatch(/\bCT\b|\d/);
    expect(body.error.details).not.toHaveProperty('limit');
    expect(body.error.details).not.toHaveProperty('remaining');
    expect(body.error.details).not.toHaveProperty('minRequiredCt');
    expect(JSON.stringify(body)).not.toMatch(/\b(80|120|50000)\b/);
    expect(limitHeaders(res)).toEqual({ limit: null, remaining: null });
    expect(db.calls).toHaveLength(0);
  });

  // The FAQ the assistant answers from said "No. The assistant runs on a free model." to "Does chatting with this
  // assistant use my usage?", while this gate refuses an account whose usage is used up: someone with none left was
  // told they could keep chatting, and their next question was refused. The answer now says what the gate does.
  it('an account whose usage is used up gets no answer, and the FAQ says the assistant pauses then', async () => {
    db.billing = { ...WALLET, wallet: { availableCt: 0 } };
    const res = await post(nextUser());
    expect(res.status).toBe(402);
    expect(db.calls).toHaveLength(0);
    const chatting = PUBLIC_FAQ_ENTRIES.find((entry) => entry.question === 'Does chatting with this assistant use my usage?');
    expect(chatting?.answer).toMatch(/use none of your usage/);
    expect(chatting?.answer).toMatch(/pause while your usage is used up/);
  });

  it('an account no usage limit applies to keeps its figures in the body (never in a header)', async () => {
    db.roleAdmins = [{ role: 'admin', is_active: true }];
    const res = await post(nextUser());
    const body = await res.json();
    expect(body.limitInfo).toMatchObject({ scope: 'free', limit: 50_000, remaining: 12_345 });
    expect(limitHeaders(res)).toEqual({ limit: null, remaining: null });
  });

  it('a guest keeps the request count (5 an hour), in the body and the headers', async () => {
    const res = await post(null);
    const body = await res.json();
    expect(body.limitInfo).toMatchObject({ scope: 'guest', limit: 5, remaining: 4 });
    expect(limitHeaders(res)).toEqual({ limit: '5', remaining: '4' });
  });
});

describe('accounts no usage limit applies to keep the figures', () => {
  it('a usage-exempt admin keeps the CT figures, the browser cost, and no money rule', async () => {
    db.roleAdmins = [{ role: 'admin', is_active: true }];
    const { system, context } = await ask(nextUser());
    expect(system).not.toContain(ASSISTANT_MONEY_RULE);
    const sent = JSON.parse(context.slice(context.indexOf('{')));
    expect(sent.account).toMatchObject({ governed: false, usage: { availableCt: 45_000, dailyRemainingCt: 12_345 } });
    expect(sent.account).not.toHaveProperty('allowance');
    expect(sent.reportSummary.cost).toEqual({ currency: 'USD', totalCost: 0.83, estimatedArtifacts: 4 });
  });

  it('a billing summary that cannot be read follows the same money rule (plan free, no CT figure invented)', async () => {
    db.billing = new Error('billing database down');
    expect(await resolveSafeAccountSummary({ id: nextUser() })).toMatchObject({ governed: true, planTier: 'free', isAdmin: false, allowance: { pctLeft: 55 } });
    budget.row = { governed: false, exempt: true };
    const exempt = await resolveSafeAccountSummary({ id: nextUser() });
    expect(exempt).toMatchObject({ governed: false, planTier: 'free' });
    expect(exempt).not.toHaveProperty('allowance');
    expect(exempt).not.toHaveProperty('usage');
  });

  it('an exempt budget row and a deployment with metering off are ungoverned too', async () => {
    budget.row = { governed: false, exempt: true };
    expect(await resolveSafeAccountSummary({ id: nextUser() })).toMatchObject({ governed: false, usage: { availableCt: 45_000 } });
    allowance.__setMeteringEnabledForTests(false);
    try {
      expect(await resolveSafeAccountSummary({ id: nextUser() })).toMatchObject({ governed: false, usage: { availableCt: 45_000 } });
    } finally {
      allowance.__setMeteringEnabledForTests(true);
    }
  });
});

describe('buildAssistantMessages', () => {
  it('carries the money rule unless the account is read as ungoverned', () => {
    const system = (account?: Record<string, unknown>) => String(buildAssistantMessages('hi', [], { view: 'home', ...(account ? { account: account as never } : {}) })[0].content);
    expect(system()).toContain(ASSISTANT_MONEY_RULE);
    expect(system({ isAuthenticated: true, governed: true })).toContain(ASSISTANT_MONEY_RULE);
    expect(system({ isAuthenticated: true })).toContain(ASSISTANT_MONEY_RULE);
    expect(system({ isAuthenticated: true, governed: false })).not.toContain(ASSISTANT_MONEY_RULE);
    // The product knowledge itself never names money, whoever is asking.
    expect(system({ isAuthenticated: true, governed: false })).not.toMatch(/\$|\bUSD\b|10,000 CT/);
  });
});
