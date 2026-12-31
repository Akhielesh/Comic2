// @vitest-environment node
// Which chat turns get the repository tools, what a free or withheld turn gets instead, and how the longer turn is
// held for. prepareChat and reserveChat run for real; nothing calls a model, GitHub or a database.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseAdmin: () => {
    throw new Error('no database in tests');
  }
}));
const mcp = vi.hoisted(() => ({ tools: 0, saved: [] as { id: string; name: string; url: string }[], servers: [] as string[], asked: [] as string[] }));
vi.mock('../services/mcpRegistry.js', () => ({ enabledMcpConfigs: async () => mcp.saved }));
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/tools/mcpClient.js')>()),
  buildMcpTools: async (servers: { id: string; url: string }[]) => {
    mcp.servers = servers.map((s) => s.url);
    const of = (name: string) => ({
      name,
      description: 'repo',
      parameters: { type: 'object', properties: {} },
      execute: async () => {
        mcp.asked.push(name);
        return { content: `from ${name}` };
      }
    });
    return [...Array.from({ length: mcp.tools }, (_, i) => of(`mcp_repo_${i}`)), ...servers.map((s) => of(`mcp_${s.id}_docs`))];
  }
}));
// What the GitHub tools answer is not the subject here.
const github = vi.hoisted(() => ({ fails: false }));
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
                if (github.fails) throw new Error('Not found in octo/plans: src/secret-plan.ts');
                return { content: 'octo/plans' };
              }
            }
          : tool
      )
  };
});
vi.mock('../services/customAgents.js', () => ({ loadCustomAgentDefinitions: async () => [] }));
vi.mock('../services/modelAccessPolicy.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/modelAccessPolicy.js')>()),
  assertModelAllowedForUser: async () => ({})
}));
const conn = vi.hoisted(() => ({ rows: [] as any[], fails: false }));
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => {
    if (conn.fails) throw new Error('db down');
    return conn.rows;
  }
}));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const model = (id: string, prompt: number) => ({
    id,
    name: id,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools', 'temperature'],
    capabilities: {},
    costClass: prompt ? 'paid' : 'free_verified',
    pricing: { promptPerToken: prompt, completionPerToken: prompt * 5, imagePerImage: 0, requestFlat: 0 }
  });
  return { ...actual, getCatalog: async () => ({ models: [model('vendor/smart', 0.000003), model('vendor/free:free', 0)], fetchedAt: Date.now(), degraded: false }) };
});
vi.mock('../ai/autoRouter.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/autoRouter.js')>()),
  pickSmartChatModel: async () => 'vendor/smart',
  pickTextModel: async () => 'vendor/free:free',
  pickTextModelChain: async () => ['vendor/free:free']
}));
// The usage budget: refuses any hold above `left` dollars, as the real one does.
const usage = vi.hoisted(() => ({ left: 100, asked: [] as any[] }));
vi.mock('../services/usageEnforcer.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/usageEnforcer.js')>()),
  reserveForOperation: async (input: any) => {
    usage.asked.push(input);
    const usd = input.estimateFloorUsd || 0;
    if (usd <= usage.left) return { allowed: true, reservation: { governed: true, estimated: { estimatedProviderCostUsd: usd } }, seed: {} };
    input.req.usageLimitDetails = { reason: 'usage_budget_exhausted' };
    return { allowed: false, details: { reason: 'usage_budget_exhausted', message: 'Not enough left.' } };
  }
}));

const { prepareChat, freeModelsOnlyPlan, reserveChat, chatHoldTokens, CHAT_HOLD_TOOL_ROUNDS, REFERENCE_SERVER_CLOSED, REPO_HOLD_TOOL_ROUNDS } = await import('./chat.js');
const { REPO_TOOL_NAMES } = await import('../ai/tools/github.js');
const { LONG_TURN_ROUNDS } = await import('../ai/longTurn.js');
const { OPENROUTER_TEXT_MODEL } = await import('../config.js');

const GITHUB = {
  id: 'c1',
  user_id: 'member-1',
  connector_id: 'github',
  status: 'connected',
  account_identifier: 'octo',
  metadata: { github: { workspaces: [{ repoId: 7, repo: 'octo/habit-tracker', createdHere: true, grantedAt: '2026-12-01T10:00:00Z' }] } }
};
const others = ['gmail', 'google_calendar', 'google_drive', 'google_sheets'].map((connector_id, i) => ({ id: `g${i}`, connector_id, status: 'connected', metadata: {} }));

type Message = { role: string; content: unknown } & Record<string, unknown>;
const request = (messages: Message[], opts: { free?: boolean; body?: Record<string, unknown>; signedOut?: boolean } = {}) =>
  ({
    body: { messages, ...opts.body },
    ...(opts.signedOut ? {} : { user: { id: 'member-1', email: 'member-1@example.com' } }),
    apiKeys: { providerKeys: { openrouter: { key: 'sk-platform', byok: false } } },
    headers: {},
    header: (name: string) => (name === 'X-Free-Only' && opts.free ? 'true' : undefined),
    path: '/'
  }) as any;
const prepare = async (messages: string | Message[], opts?: Parameters<typeof request>[1]) => {
  const list = typeof messages === 'string' ? [{ role: 'user', content: messages }] : messages;
  const out = await prepareChat(request(list, opts));
  if (!('prepared' in out)) throw new Error(JSON.stringify(out.error));
  return out.prepared;
};
const names = (p: { tools: { name: string }[] }) => p.tools.map((t) => t.name);
const repoTools = (p: { tools: { name: string }[] }) => names(p).filter((n) => n.startsWith('repo_'));

beforeEach(() => {
  conn.rows = [GITHUB];
  conn.fails = false;
  mcp.tools = 0;
  mcp.saved = [];
  mcp.servers = [];
  mcp.asked = [];
  github.fails = false;
  usage.left = 100;
  usage.asked = [];
});

describe('with GitHub linked', () => {
  it('work in a repository gets all six tools, the strong model and the longer turn', async () => {
    for (const text of ['Fix the bug in my repo', 'run the tests', 'What does https://github.com/facebook/react export?', 'add dark mode to habit-tracker']) {
      const p = await prepare(text);
      expect(repoTools(p), text).toEqual(REPO_TOOL_NAMES);
      expect(p.maxToolRounds, text).toBe(LONG_TURN_ROUNDS);
      expect(p.model, text).toBe('vendor/smart');
      expect(p.webSearch, text).toBe(false);
      expect(p.connectorPrivacy?.connectorData, text).toBe(true);
    }
  });

  it('the limit on the menu takes other tools, never one of the six', async () => {
    conn.rows = [...others, GITHUB];
    mcp.tools = 12;
    const p = await prepare('Read my email and calendar, look at the sheet in my drive, then fix the bug in my repo and open a pull request about the weather map chart', {
      body: { mcpServers: [{ id: 'm', name: 'm', url: 'https://mcp.example.com' }] }
    });
    expect(repoTools(p)).toEqual(REPO_TOOL_NAMES);
    expect(names(p)).toContain('web_search');
    expect(p.tools.length).toBeLessThanOrEqual(20);
  });

  it('a short "go on" stays with the work and its model; a thank you does not', async () => {
    const history = [
      { role: 'user', content: 'Create a repo called shop and build it' },
      { role: 'assistant', content: 'Press the button to create it.' }
    ];
    for (const text of ['ok', 'I created octo/shop on GitHub. Go ahead.']) {
      const p = await prepare([...history, { role: 'user', content: text }]);
      expect(repoTools(p), text).toEqual(REPO_TOOL_NAMES);
      expect(p.model, text).toBe('vendor/smart');
    }
    const thanks = await prepare([...history, { role: 'user', content: 'thanks' }]);
    expect(repoTools(thanks)).toEqual(['repo_browse']);
    expect(thanks.model).toBe(OPENROUTER_TEXT_MODEL);
  });

  it('anything else gets repo_browse alone, in an ordinary turn', async () => {
    for (const text of ['explain this python code', 'run a 5k plan', 'What should I cook tonight?']) {
      const p = await prepare(text);
      expect(repoTools(p), text).toEqual(['repo_browse']);
      expect(p.maxToolRounds, text).toBeUndefined();
    }
  });
});

describe('a message that only may be about their code', () => {
  const text = 'fix the login bug in my app, and what is the weather in Paris today?';

  it('is an ordinary turn that has the repository tools too', async () => {
    conn.rows = [];
    const ordinary = await prepare(text);
    expect(repoTools(ordinary)).toEqual([]);
    conn.rows = [GITHUB];
    const p = await prepare(text);
    expect([...repoTools(p)].sort()).toEqual([...REPO_TOOL_NAMES].sort());
    // Everything an ordinary turn of theirs has, in its order; the others come after it.
    const usual = ['repo_browse', ...names(ordinary)].slice(0, 14);
    expect(names(p).slice(0, usual.length)).toEqual(usual);
    expect(p.webSearch).toBe(true);
    expect(p.webSearch).toBe(ordinary.webSearch);
    expect(p.maxToolRounds).toBeUndefined();
    expect(p.model).toBe('vendor/smart');
  });

  it('may become a long turn, which one that is long already and one without an account may not', async () => {
    expect((await prepare(text)).growsLong).toBe(true);
    expect((await prepare('Fix the bug in my repo')).growsLong).toBeUndefined();
    conn.rows = [];
    for (const other of [text, 'Create a new GitHub repo for my todo app']) expect((await prepare(other)).growsLong, other).toBeUndefined();
  });

  it('keeps the strong model for a short reply too', async () => {
    const history = [
      { role: 'user', content: 'refactor the auth middleware' },
      { role: 'assistant', content: 'I can split it in two. Shall I?' }
    ];
    const p = await prepare([...history, { role: 'user', content: 'yes' }]);
    expect([...repoTools(p)].sort()).toEqual([...REPO_TOOL_NAMES].sort());
    expect(p.model).toBe('vendor/smart');
  });

  it('the answer to "which repository?" is work in it', async () => {
    const p = await prepare([
      { role: 'user', content: 'refactor the auth middleware' },
      { role: 'assistant', content: 'Which repository is it in?' },
      { role: 'user', content: 'octo/shop' }
    ]);
    expect(p.maxToolRounds).toBe(LONG_TURN_ROUNDS);
  });

  it('on free models it has none of them, and no notice either', async () => {
    const p = await prepare('fix the login bug in my app', { free: true });
    expect(repoTools(p)).toEqual([]);
    expect(p.connectorPrivacy?.connectorIntent).toBe(false);
    expect(p.prepNotices).toBeUndefined();
  });
});

describe('a message whose words do not say it is about their code', () => {
  const text = 'What should I cook tonight?';
  const later = (p: { opensLater?: { after: string; tools: { name: string }[] } }) => p.opensLater?.tools.map((t) => t.name);

  it('starts with repo_browse alone, and keeps the other five for when that has answered', async () => {
    const p = await prepare(text);
    expect(repoTools(p)).toEqual(['repo_browse']);
    expect(p.opensLater?.after).toBe('repo_browse');
    expect([...(later(p) || []), 'repo_browse'].sort()).toEqual([...REPO_TOOL_NAMES].sort());
    expect(p.growsLong).toBe(true);
    // An ordinary turn otherwise: its rounds and its hold.
    expect(p.maxToolRounds).toBeUndefined();
  });

  it('has none to add where all six are there from the start', async () => {
    for (const other of ['Fix the bug in my repo', 'fix the login bug in my app']) expect((await prepare(other)).opensLater, other).toBeUndefined();
  });

  it('has none without a linked account, signed out, on free models, or with Live off', async () => {
    expect((await prepare(text, { free: true })).opensLater).toBeUndefined();
    expect((await prepare(text, { signedOut: true })).opensLater).toBeUndefined();
    conn.rows = [others[0]];
    const p = await prepare(text);
    expect(p.opensLater).toBeUndefined();
    expect(p.growsLong).toBeUndefined();
    expect(repoTools(p)).toEqual([]);
  });

  it('loses them with the others when the turn is planned again on free models', async () => {
    const p = await prepare(text);
    const free = await freeModelsOnlyPlan(p);
    expect(free).not.toBeNull();
    expect(free!.opensLater).toBeUndefined();
    expect(free!.growsLong).toBeUndefined();
    expect(repoTools(free!)).toEqual([]);
  });
});

describe('the reference servers for documentation', () => {
  const asks = 'Which version of the react api does this need? ';

  it('are there for a question about a library, not where a repository of theirs can be read', async () => {
    await prepare(`${asks}explain hooks`);
    expect(mcp.servers.length).toBeGreaterThan(0);
    for (const text of ['In my GitHub repository octo/plans, fix the failing login test', 'GitHub is connected. Go ahead.', `${asks}Fix the login bug in my app.`]) {
      mcp.servers = [];
      const p = await prepare(text);
      expect(repoTools(p).length, text).toBe(6);
      expect(mcp.servers, text).toEqual([]);
    }
  });

  const docs = (p: { tools: { name: string }[] }) => names(p).filter((n) => /^mcp_(?:context7|deepwiki)_/.test(n));
  const run = async (p: { tools: { name: string; execute: (args: Record<string, unknown>) => Promise<{ content: string }> }[] }, name: string) =>
    (await p.tools.find((t) => t.name === name)!.execute({ query: 'react hooks' })).content;

  it('answer an ordinary turn until it has read a repository, and are not asked any more after that', async () => {
    for (const fails of [false, true]) {
      github.fails = fails;
      mcp.asked = [];
      const p = await prepare(`${asks}explain hooks`);
      expect(repoTools(p)).toEqual(['repo_browse']);
      expect(docs(p)).toHaveLength(2);
      for (const name of docs(p)) expect(await run(p, name)).toBe(`from ${name}`);
      await run(p, 'repo_browse').catch(() => undefined);
      for (const name of docs(p)) expect(await run(p, name)).toBe(REFERENCE_SERVER_CLOSED);
      expect(mcp.asked).toEqual(docs(p));
      // The next turn starts open.
      const next = await prepare(`${asks}explain hooks`);
      expect(await run(next, docs(next)[0])).toBe(`from ${docs(next)[0]}`);
    }
  });

  it('are left out of a conversation that holds repository content', async () => {
    const first = { role: 'user', content: 'what can you tell me' };
    for (const answer of [
      { role: 'assistant', content: 'It has two pages.', connectorData: true },
      { role: 'assistant', content: 'It has two pages.', toolEvents: [{ tool: 'repo_read', ok: true }] },
      { role: 'assistant', content: 'Done.', artifacts: [{ type: 'github_workspace' }] },
      { role: 'assistant', content: 'Stopped before finishing. Work so far in octo/plans: branch dreamstream/login.' }
    ]) {
      const filler = Array.from({ length: 4 }, () => [{ role: 'user', content: 'and a poem' }, { role: 'assistant', content: 'Roses are red.' }]).flat();
      const p = await prepare([first, answer, ...filler, { role: 'user', content: `${asks}explain hooks` }]);
      expect(docs(p), JSON.stringify(answer)).toEqual([]);
      expect(mcp.servers).toEqual([]);
    }
    const p = await prepare([first, { role: 'assistant', content: 'Hooks are functions.' }, { role: 'user', content: `${asks}explain hooks` }]);
    expect(docs(p)).toHaveLength(2);
  });

  it('stay for somebody without a linked GitHub account, whatever else is linked', async () => {
    conn.rows = [others[0]];
    const p = await prepare([
      { role: 'user', content: 'read my mail' },
      { role: 'assistant', content: 'Two new messages.', connectorData: true },
      { role: 'user', content: `${asks}explain hooks` }
    ]);
    expect(docs(p)).toHaveLength(2);
    for (const name of docs(p)) expect(await run(p, name)).toBe(`from ${name}`);
  });

  // The composer's own switch for DeepWiki, a preset saved in Settings, and the address written another way.
  const SWITCHED_ON: [string, { id: string; name: string; url: string }][] = [
    ['switched on in the composer', { id: 'builtin:deepwiki', name: 'DeepWiki', url: 'https://mcp.deepwiki.com/mcp' }],
    ['saved from a preset', { id: '5b0f6a52-3c1e-4d7a-9f10-2f6a4b8c9d01', name: 'Context7', url: 'https://mcp.context7.com/mcp' }],
    ['written another way', { id: 'docs', name: 'Docs', url: 'https://MCP.DeepWiki.com./sse/' }]
  ];
  it.each(SWITCHED_ON)('one of them that was %s follows the same rule', async (_, server) => {
    const tool = `mcp_${server.id}_docs`;
    for (const saved of [false, true]) {
      mcp.saved = saved ? [server] : [];
      const opts = saved ? {} : { body: { mcpServers: [server] } };
      for (const text of ['Fix the bug in my github repo', `${asks}Fix the login bug in my app.`]) {
        mcp.servers = [];
        expect(names(await prepare(text, opts)), text).not.toContain(tool);
        expect(mcp.servers, text).toEqual([]);
      }
      const holds = [{ role: 'user', content: 'what is in it' }, { role: 'assistant', content: 'Two pages.', connectorData: true }, { role: 'user', content: 'explain hooks' }];
      expect(names(await prepare(holds, opts))).not.toContain(tool);

      mcp.asked = [];
      const p = await prepare('the prices are off by a cent again', opts);
      expect(repoTools(p)).toEqual(['repo_browse']);
      expect(await run(p, tool)).toBe(`from ${tool}`);
      await run(p, 'repo_browse');
      expect(await run(p, tool)).toBe(REFERENCE_SERVER_CLOSED);
      expect(mcp.asked).toEqual([tool]);
    }
  });

  it('a server of their own at another address stays, whatever it is called', async () => {
    const own = { id: 'deepwiki', name: 'DeepWiki', url: 'https://deepwiki.example.com/mcp' };
    const opts = { body: { mcpServers: [own] } };
    await prepare('Fix the bug in my github repo', opts);
    expect(mcp.servers).toEqual([own.url]);
    const p = await prepare('the prices are off by a cent again', opts);
    await run(p, 'repo_browse');
    expect(await run(p, 'mcp_deepwiki_docs')).toBe('from mcp_deepwiki_docs');
  });

  it('a server of their own stays open after a repository was read', async () => {
    const p = await prepare(`${asks}explain hooks`, { body: { mcpServers: [{ id: 'mine', name: 'mine', url: 'https://mcp.example.com' }] } });
    await run(p, 'repo_browse');
    expect(await run(p, 'mcp_mine_docs')).toBe('from mcp_mine_docs');
  });

  it('a server of their own stays', async () => {
    await prepare('Fix the bug in my github repo', { body: { mcpServers: [{ id: 'm', name: 'm', url: 'https://mcp.example.com' }] } });
    expect(mcp.servers).toEqual(['https://mcp.example.com']);
  });
});

describe('with two GitHub accounts', () => {
  it('the repositories it knows are those of the account linked last', async () => {
    const older = { ...GITHUB, id: 'c0', created_at: '2026-10-01T00:00:00Z', updated_at: '2026-12-30T00:00:00Z', metadata: { github: { workspaces: [], linkedAt: '2026-10-01T00:00:00Z' } } };
    const newer = { ...GITHUB, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-01T00:00:00Z', metadata: { github: { ...GITHUB.metadata.github, linkedAt: '2026-11-01T00:00:00Z' } } };
    for (const rows of [[older, newer], [newer, older]]) {
      conn.rows = rows;
      expect(repoTools(await prepare('look at habit-tracker'))).toEqual(REPO_TOOL_NAMES);
    }
  });
});

describe('without GitHub linked', () => {
  beforeEach(() => {
    conn.rows = [];
  });

  it('a clear request gets the tools, so that their card can offer to connect; the turn stays ordinary', async () => {
    const p = await prepare('Create a new GitHub repo for my todo app');
    expect(repoTools(p)).toEqual(REPO_TOOL_NAMES);
    expect(p.maxToolRounds).toBeUndefined();
  });

  it('nothing less does, whatever the keywords say', async () => {
    for (const text of ['explain this python code', 'run the tests', 'run a 5k plan', 'How do I open a pull request?', 'search github for a rust http library']) {
      expect(repoTools(await prepare(text)), text).toEqual([]);
    }
  });

  it('a lookup that failed counts as not linked', async () => {
    conn.fails = true;
    expect(repoTools(await prepare('run the tests'))).toEqual([]);
    expect((await prepare('push this to github')).maxToolRounds).toBeUndefined();
  });

  it('a disconnected account is not a linked one', async () => {
    conn.rows = [{ ...GITHUB, status: 'disconnected' }];
    expect(repoTools(await prepare('run the tests'))).toEqual([]);
  });
});

describe('a turn on free models', () => {
  it('has none of the tools, linked or not, and says so', async () => {
    const linked = await prepare('Fix the bug in my repo', { free: true });
    expect(repoTools(linked)).toEqual([]);
    expect(linked.maxToolRounds).toBeUndefined();
    expect(linked.connectorPrivacy).toMatchObject({ withheld: true, connectorIntent: true });
    expect(linked.systemPrompt).toMatch(/CONNECTED ACCOUNTS ARE OFF/);

    conn.rows = [];
    const unlinked = await prepare('Create a new GitHub repo for my todo app', { free: true });
    expect(repoTools(unlinked)).toEqual([]);
    expect(unlinked.systemPrompt).toMatch(/GitHub cannot be reached in this reply/);
    expect(unlinked.prepNotices?.[0].message).toMatch(/Nothing was done on GitHub.*turn off Free only/);
    expect((await prepare('What should I cook tonight?', { free: true })).prepNotices).toBeUndefined();
  });

  it('says so only when the message asks for work on GitHub', async () => {
    conn.rows = [];
    for (const text of [
      'Draft a PR statement about the recall',
      'Make a training plan to beat my PR',
      'Send the PR team an email',
      'Add my GitHub link to this resume',
      'I want to commit these verses to memory',
      'Commit these changes to the essay',
      'fix the login bug in my app'
    ]) {
      const p = await prepare(text, { free: true });
      expect(p.prepNotices, text).toBeUndefined();
      expect(p.systemPrompt || '', text).not.toMatch(/GitHub cannot be reached/);
    }
  });

  it('a free model they picked themselves: the notice says to pick another', async () => {
    conn.rows = [];
    const p = await prepare('build me a todo app and put it on github', { body: { model: 'vendor/free:free' } });
    expect(repoTools(p)).toEqual([]);
    expect(p.prepNotices?.[0].message).toMatch(/Pick a standard model and ask again\.$/);
  });
});

describe('the hold of the longer turn', () => {
  it('covers a third of its rounds, as an ordinary hold does', () => {
    const ordinary = chatHoldTokens({ tools: [{}] }, 1_000);
    const long = chatHoldTokens({ tools: [{}], maxToolRounds: LONG_TURN_ROUNDS }, 1_000);
    expect(REPO_HOLD_TOOL_ROUNDS).toBe(LONG_TURN_ROUNDS / 3);
    expect(REPO_HOLD_TOOL_ROUNDS).toBeGreaterThan(CHAT_HOLD_TOOL_ROUNDS);
    expect(long.inputTokens).toBeGreaterThan(ordinary.inputTokens);
    expect(long.outputTokens).toBeGreaterThan(ordinary.outputTokens);
  });

  const hold = async (text: string, left: number, metadata = {}) => {
    usage.left = left;
    const req = request([{ role: 'user', content: text }]);
    const p = await prepare(text);
    return { req, p, gate: await reserveChat(req, p, metadata) };
  };

  it('with enough left, the long turn runs under its own hold', async () => {
    const { gate } = await hold('Fix the bug in my repo', 100);
    expect(gate).toMatchObject({ ok: true, p: { maxToolRounds: LONG_TURN_ROUNDS } });
    expect(usage.asked).toHaveLength(1);
  });

  it('with less left, it becomes an ordinary turn on the same model instead of a refusal', async () => {
    const long = await hold('Fix the bug in my repo', 100);
    const large = usage.asked[0].estimateFloorUsd;
    usage.asked = [];
    const { gate, req } = await hold('Fix the bug in my repo', large * 0.6);
    expect(usage.asked).toHaveLength(2);
    expect(usage.asked[1].estimateFloorUsd).toBeLessThan(large * 0.6);
    expect(gate).toMatchObject({ ok: true, p: { model: long.p.model } });
    if (gate.ok) {
      expect(gate.p.maxToolRounds).toBeUndefined();
      expect(repoTools(gate.p)).toEqual(REPO_TOOL_NAMES);
      expect(gate.degradedFrom).toBeUndefined();
    }
    expect(req.usageLimitDetails).toBeUndefined();
  });

  it('with nothing left, the free re-plan drops the tools and says that nothing was done', async () => {
    conn.rows = [];
    const { gate } = await hold('Create a new GitHub repo for my todo app', 0);
    expect(gate.ok).toBe(true);
    if (gate.ok) {
      expect(gate.degradedFrom).toBeDefined();
      expect(repoTools(gate.p)).toEqual([]);
      expect(gate.p.maxToolRounds).toBeUndefined();
      expect(gate.p.growsLong).toBeUndefined();
      expect(gate.p.systemPrompt).toMatch(/GitHub cannot be reached/);
      expect(gate.p.prepNotices?.some((n) => /Nothing was done on GitHub/.test(n.message))).toBe(true);
    }
  });

  it('an agent-team run is held as before', async () => {
    const { p } = await hold('Fix the bug in my repo', 100, { swarm: true });
    const outputs = usage.asked[0].outputTokens;
    expect(outputs).toBe(chatHoldTokens({ tools: p.tools }, 0).outputTokens);
  });
});
