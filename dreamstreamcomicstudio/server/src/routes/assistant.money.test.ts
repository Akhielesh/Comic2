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
  billing: null as null | { plan: { id: string }; usage: { dailyRemainingCt: number }; wallet: { availableCt: number } } | Error,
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
const { buildAssistantMessages, ASSISTANT_MONEY_RULE } = await import('../ai/assistant.js');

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

const WALLET = { plan: { id: 'free' }, usage: { dailyRemainingCt: 12_345 }, wallet: { availableCt: 45_000 } };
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
app.use('/api/assistant', assistantRouter);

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
const MONEY = /\$|\bUSD\b|totalCost|availableCt|dailyRemainingCt|45,?000|12,?345|0\.83/i;

describe('the governed assistant hears percent, never money', () => {
  it("the product's own 'Tokens & limits' question: no $, USD or CT balance anywhere in what the model is sent", async () => {
    const { system, context, all } = await ask(nextUser());
    expect(all).not.toMatch(MONEY);
    expect(system).toContain(ASSISTANT_MONEY_RULE);
    // The percent the usage meter shows (4.5 of 10 used: 55% left), and nothing else about the allowance.
    const sent = JSON.parse(context.slice(context.indexOf('{')));
    expect(sent.account).toMatchObject({ governed: true, allowance: { pctLeft: 55, exhausted: false, resetsAt: null } });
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

  it('a governed account on its own keys stays governed (its platform-funded calls still use the allowance)', async () => {
    db.billing = { ...WALLET, plan: { id: 'pro' } };
    const out = await resolveSafeAccountSummary({ id: nextUser(), email: 'own-key@example.test' });
    expect(out).toMatchObject({ governed: true, planTier: 'pro', usage: { isPremium: true } });
    expect(out.usage).not.toHaveProperty('availableCt');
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
