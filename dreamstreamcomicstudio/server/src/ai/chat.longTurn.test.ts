// @vitest-environment node
// A turn that works in a repository runs more rounds than an ordinary one. These hold what keeps that safe: the round
// limit, the time limit, the spend cap before every round, the shortened old results, and an ending that says where
// the work stands. No network: the provider is a fake behind the gateway.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';
import type { ToolTurn } from './tools/types.js';

type Step = (req: GenerateTextRequest) => Partial<GenerateTextResult>;
const fake = vi.hoisted(() => ({ next: null as unknown as Step, requests: [] as GenerateTextRequest[] }));

vi.mock('./gateway.js', () => {
  const generateText = async (req: GenerateTextRequest) => {
    // The engine keeps adding to its list, so what was sent is copied.
    fake.requests.push({ ...req, messages: structuredClone(req.messages) });
    return { text: '', model: req.model, usage: {}, ...fake.next(req) } as GenerateTextResult;
  };
  return {
    getProvider: () => ({ id: 'openrouter', generateText, generateTextStream: generateText, generateImage: vi.fn(), listModels: vi.fn() }),
    resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false })
  };
});

const { MAX_TOOL_ITERATIONS, repoWorkBlock, runChat } = await import('./chat.js');
const { LONG_TURN_LAST_WORDS, LONG_TURN_MS, LONG_TURN_NOT_RUN, LONG_TURN_ROUNDS, LONG_TURN_TIME_NOTICE, LONG_TURN_TOOLS, SHORTEN_ABOVE_CHARS } = await import('./longTurn.js');

const tool = (name: string, execute: (args: Record<string, unknown>) => Promise<{ content: string; artifacts?: any[] }>) => ({
  name,
  description: name,
  parameters: { type: 'object', properties: {} },
  execute: vi.fn(execute)
});
const chars = (req: GenerateTextRequest) => JSON.stringify(req.messages).length;
const lastMessage = (req: GenerateTextRequest) => req.messages[req.messages.length - 1];

/** Always asks for another round while it may, by the protocol of the provider. */
const keepGoing = (name: string, args: () => Record<string, unknown>, json = false): Step => {
  let n = 0;
  return (req) => {
    n += 1;
    const usage = { promptTokens: 100, completionTokens: 10, costUsd: 0.01 };
    const last = String(lastMessage(req)?.content || '');
    if (json) return { text: last === LONG_TURN_LAST_WORDS ? 'Where it stands.' : JSON.stringify({ tool_calls: [{ name, arguments: args() }] }), usage };
    return req.tools?.length ? { toolCalls: [{ id: `c${n}`, name, arguments: JSON.stringify(args()) }], usage } : { text: 'Where it stands.', usage };
  };
};

const base = {
  provider: 'openrouter' as const,
  apiKey: 'k',
  model: 'acme/strong',
  messages: [{ role: 'user' as const, content: 'Fix the total in my shop repo' }],
  timeoutMs: 50_000
};
const calls = (t: ReturnType<typeof tool>) => t.execute.mock.calls.length;

beforeEach(() => {
  fake.requests = [];
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each([
  ['native tool calls', 'openrouter' as const, false],
  ['the JSON protocol', 'nvidia' as const, true]
])('a long turn over %s', (_label, provider, json) => {
  it('an ordinary turn still stops at its own limit', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    fake.next = keepGoing('repo_browse', () => ({ repo: 'o/r' }), json);
    await runChat({ ...base, provider, tools: [browse] }).catch(() => undefined);
    expect(calls(browse)).toBe(MAX_TOOL_ITERATIONS);
    expect(fake.requests.some((r) => String(lastMessage(r).content) === LONG_TURN_LAST_WORDS)).toBe(false);
  });

  it('runs as many rounds as asked for, then answers with where the work stands and says so', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    fake.next = keepGoing('repo_browse', () => ({ repo: 'o/r' }), json);
    const out = await runChat({ ...base, provider, tools: [browse], maxToolRounds: LONG_TURN_ROUNDS });
    expect(calls(browse)).toBe(LONG_TURN_ROUNDS);
    expect(fake.requests).toHaveLength(LONG_TURN_ROUNDS + 1);
    expect(lastMessage(fake.requests[LONG_TURN_ROUNDS])).toEqual({ role: 'user', content: LONG_TURN_LAST_WORDS });
    expect(out.text).toBe('Where it stands.');
    expect(out.notices?.filter((n) => n.message.includes(`${LONG_TURN_ROUNDS}-step tool limit`))).toHaveLength(1);
  });

  it('nobody gets more than the limit by asking', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    fake.next = keepGoing('repo_browse', () => ({ repo: 'o/r' }), json);
    await runChat({ ...base, provider, tools: [browse], maxToolRounds: 500 });
    expect(calls(browse)).toBe(LONG_TURN_ROUNDS);
  });

  it('stops for time: the round asked for too late is not run, and the notice says how to go on', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const started = Date.now();
    const slow = tool('repo_run', async () => {
      vi.setSystemTime(Date.now() + 3 * 60_000);
      return { content: 'passed' };
    });
    fake.next = keepGoing('repo_run', () => ({ repo: 'o/r', commands: ['npm test'] }), json);
    const out = await runChat({ ...base, provider, tools: [slow], maxToolRounds: LONG_TURN_ROUNDS });
    expect(calls(slow)).toBe(4);
    expect(Date.now() - started).toBeGreaterThan(LONG_TURN_MS);
    expect(lastMessage(fake.requests[4]).content).toBe(LONG_TURN_LAST_WORDS);
    expect(out.notices?.map((n) => n.message)).toContain(LONG_TURN_TIME_NOTICE);
    expect(out.text).toBe('Where it stands.');
  });

  it('an ordinary turn that can run code on GitHub watches the clock too: its hold counts for 20 minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const slow = tool('repo_run', async () => {
      vi.setSystemTime(Date.now() + 3 * 60_000);
      return { content: 'passed' };
    });
    fake.next = keepGoing('repo_run', () => ({ repo: 'o/r', commands: ['npm test'] }), json);
    const out = await runChat({ ...base, provider, tools: [slow] });
    expect(calls(slow)).toBe(4);
    expect(out.notices?.map((n) => n.message)).toContain(LONG_TURN_TIME_NOTICE);
  });

  it('a round whose time ran out while the model was writing it is not run', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const write = tool('repo_write', async () => ({ content: 'Committed' }));
    const step = keepGoing('repo_write', () => ({ repo: 'o/r', files: [] }), json);
    fake.next = (req) => {
      vi.setSystemTime(Date.now() + LONG_TURN_MS + 1);
      return step(req);
    };
    await runChat({ ...base, provider, tools: [write], maxToolRounds: LONG_TURN_ROUNDS });
    expect(calls(write)).toBe(0);
    expect(JSON.stringify(fake.requests[1].messages)).toContain(LONG_TURN_NOT_RUN.slice(0, 40));
  });

  it('the spend cap stops it exactly as it stops any turn', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    fake.next = (req) => (fake.requests.length > 6 && json ? { text: 'Closing.', usage: { costUsd: 0.01 } } : keepGoing('repo_browse', () => ({ repo: 'o/r' }), json)(req));
    const out = await runChat({
      ...base,
      provider,
      tools: [browse],
      maxToolRounds: LONG_TURN_ROUNDS,
      budget: { holdUsd: 0.045, spentUsd: async (usage) => usage.providerCostUsd ?? 0, callUsd: async () => 0.01 }
    });
    // Calls 1 to 4 fit the hold; the fifth goes past it, so its tools do not run and one closing answer follows.
    expect(calls(browse)).toBe(4);
    expect(out.usage?.providerCostUsd).toBeLessThan(0.045 + 0.03);
  });

  it('what it sends stops growing: old files and old results are shortened, the latest stay whole', async () => {
    const page = `=== src/total.ts (900 lines)\n${'1| const x = 1;\n'.repeat(1_200)}`;
    const write = tool('repo_write', async () => ({ content: page }));
    fake.next = keepGoing('repo_write', () => ({ repo: 'o/r', message: 'step', files: [{ path: 'src/total.ts', content: 'y'.repeat(12_000) }] }), json);
    await runChat({ ...base, provider, tools: [write], maxToolRounds: LONG_TURN_ROUNDS });
    const sizes = fake.requests.map(chars);
    expect(Math.max(...sizes)).toBeLessThan(SHORTEN_ABOVE_CHARS * 1.6);
    const late = fake.requests[20].messages;
    const text = JSON.stringify(late);
    expect(text).toContain('sentCharacters');
    expect(text).toContain('of this earlier result were left out');
    // The round just finished is there in full, and every result still stands inside its fence.
    expect(JSON.stringify(late.slice(-2))).toContain('y'.repeat(12_000));
    const results = late.filter((m) => String(m.content).includes('src/total.ts (900 lines)') && m.role !== 'assistant');
    expect(results).toHaveLength(20);
    for (const r of results) expect(String(r.content)).toMatch(/untrusted/i);
  });
});

describe.each([
  ['native tool calls', 'openrouter' as const, false],
  ['the JSON protocol', 'nvidia' as const, true]
])('a turn that grows long over %s', (_label, provider, json) => {
  const set = () => LONG_TURN_TOOLS.concat('repo_browse', 'repo_read').map((name) => tool(name, async () => ({ content: 'done' })));
  const total = (tools: ReturnType<typeof tool>[]) => tools.reduce((sum, t) => sum + calls(t), 0);

  it.each([...LONG_TURN_TOOLS])('from the first %s it may run as many rounds as a long turn', async (name) => {
    const tools = set();
    let n = 0;
    const [look, work] = [keepGoing('repo_browse', () => ({ repo: 'o/r' }), json), keepGoing(name, () => ({ repo: 'o/r' }), json)];
    // Its last ordinary round is the one that starts working.
    fake.next = (req) => ((n += 1) < MAX_TOOL_ITERATIONS ? look(req) : work(req));
    const out = await runChat({ ...base, provider, tools, growsLong: { tools: LONG_TURN_TOOLS } });
    expect(total(tools)).toBe(LONG_TURN_ROUNDS);
    expect(lastMessage(fake.requests[LONG_TURN_ROUNDS]).content).toBe(LONG_TURN_LAST_WORDS);
    expect(out.notices?.filter((notice) => notice.message.includes(`${LONG_TURN_ROUNDS}-step tool limit`))).toHaveLength(1);
  });

  it('looking around does not make it longer, and asks for no hold', async () => {
    for (const name of ['repo_browse', 'repo_read']) {
      const tools = set();
      const hold = vi.fn(async () => 1);
      fake.next = keepGoing(name, () => ({ repo: 'o/r' }), json);
      await runChat({ ...base, provider, tools, budget: { holdUsd: 5 }, growsLong: { tools: LONG_TURN_TOOLS, hold } });
      expect(total(tools), name).toBe(MAX_TOOL_ITERATIONS);
      expect(hold, name).not.toHaveBeenCalled();
    }
  });

  it('a tool it was not offered does not make it longer', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    const hold = vi.fn(async () => 1);
    let n = 0;
    const [look, work] = [keepGoing('repo_browse', () => ({ repo: 'o/r' }), json), keepGoing('repo_write', () => ({ repo: 'o/r' }), json)];
    fake.next = (req) => ((n += 1) === 1 && !json ? work(req) : look(req));
    await runChat({ ...base, provider, tools: [browse], budget: { holdUsd: 5 }, growsLong: { tools: LONG_TURN_TOOLS, hold } });
    expect(calls(browse)).toBeLessThanOrEqual(MAX_TOOL_ITERATIONS);
    expect(hold).not.toHaveBeenCalled();
  });

  it('under a budget it asks once for what the added rounds need, and that adds to the cap', async () => {
    const tools = set();
    const hold = vi.fn(async () => 0.1);
    const onRound = vi.fn();
    fake.next = keepGoing('repo_write', () => ({ repo: 'o/r' }), json);
    const out = await runChat({ ...base, provider, tools, budget: { holdUsd: 0.055, onRound }, growsLong: { tools: LONG_TURN_TOOLS, hold } });
    expect(hold).toHaveBeenCalledTimes(1);
    expect(onRound.mock.calls[0][0].holdUsd).toBeCloseTo(0.155, 6);
    // One cent a call: the round asked for by the sixteenth is past both holds.
    expect(total(tools)).toBe(15);
    expect(onRound.mock.calls.at(-1)![0]).toMatchObject({ round: 16, stop: true });
    expect(out.notices?.some((notice) => notice.tool === 'usage_budget')).toBe(true);
  });

  it.each([
    ['refused', async () => null],
    ['not to be had', async () => Promise.reject(new Error('db down'))],
    ['unreadable', async () => Number.NaN],
    ['missing', undefined]
  ])('stays as long as it was when that hold is %s, under the cap it had', async (_name, hold) => {
    const tools = set();
    const onRound = vi.fn();
    fake.next = keepGoing('repo_write', () => ({ repo: 'o/r' }), json);
    await runChat({ ...base, provider, tools, budget: { holdUsd: 5, onRound }, growsLong: { tools: LONG_TURN_TOOLS, ...(hold ? { hold } : {}) } });
    expect(total(tools)).toBe(MAX_TOOL_ITERATIONS);
    expect(onRound.mock.calls.every(([round]) => round.holdUsd === 5)).toBe(true);
  });

  it('its clock started with the turn, not when it grew', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const browse = tool('repo_browse', async () => {
      vi.setSystemTime(Date.now() + 3 * 60_000);
      return { content: 'files' };
    });
    const run = tool('repo_run', async () => {
      vi.setSystemTime(Date.now() + 3 * 60_000);
      return { content: 'passed' };
    });
    let n = 0;
    const [look, work] = [keepGoing('repo_browse', () => ({ repo: 'o/r' }), json), keepGoing('repo_run', () => ({ repo: 'o/r' }), json)];
    fake.next = (req) => ((n += 1) <= 3 ? look(req) : work(req));
    const out = await runChat({ ...base, provider, tools: [browse, run], growsLong: { tools: LONG_TURN_TOOLS } });
    expect([calls(browse), calls(run)]).toEqual([3, 1]);
    expect(out.notices?.map((notice) => notice.message)).toContain(LONG_TURN_TIME_NOTICE);
  });

  it('past its time it asks for no hold', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const write = tool('repo_write', async () => ({ content: 'Committed' }));
    const run = tool('repo_run', async () => ({ content: 'passed' }));
    const hold = vi.fn(async () => 1);
    const step = keepGoing('repo_write', () => ({ repo: 'o/r', files: [] }), json);
    fake.next = (req) => {
      vi.setSystemTime(Date.now() + LONG_TURN_MS + 1);
      return step(req);
    };
    await runChat({ ...base, provider, tools: [write, run], budget: { holdUsd: 5 }, growsLong: { tools: LONG_TURN_TOOLS, hold } });
    expect(calls(write)).toBe(0);
    expect(hold).not.toHaveBeenCalled();
  });
});

describe.each([
  ['native tool calls', 'openrouter' as const, false],
  ['the JSON protocol', 'nvidia' as const, true]
])('tools that join a turn once another has answered, over %s', (_label, provider, json) => {
  const systemOf = (req: GenerateTextRequest) => String(req.messages.find((m) => m.role === 'system')?.content || '');
  /** Is the model told of this tool in the request? */
  const offers = (req: GenerateTextRequest, name: string) => (json ? systemOf(req).includes(`- ${name}: ${name}\n`) : Boolean(req.tools?.some((t) => t.function.name === name)));
  const others = () => ['repo_read', 'repo_create', 'repo_write', 'repo_run', 'repo_ship'].map((name) => tool(name, async () => ({ content: `${name} done` })));
  const by = (tools: ReturnType<typeof tool>[], name: string) => tools.find((t) => t.name === name)!;
  /** Calls the tools in this order, and answers after the last. */
  const inTurn = (...names: string[]): Step => {
    let n = 0;
    return () => {
      const name = names[n];
      n += 1;
      if (!name) return { text: 'All done.' };
      return json ? { text: JSON.stringify({ tool_calls: [{ name, arguments: { repo: 'o/r' } }] }) } : { toolCalls: [{ id: `c${n}`, name, arguments: '{"repo":"o/r"}' }] };
    };
  };

  it('are there from the next round on, with how to use them, and do the work in the same turn', async () => {
    const [browse, search, later] = [tool('repo_browse', async () => ({ content: 'files' })), tool('web_search', async () => ({ content: 'pages' })), others()];
    fake.next = inTurn('web_search', 'repo_browse', 'repo_read', 'repo_write');
    const out = await runChat({ ...base, provider, tools: [browse, search], opensLater: { after: 'repo_browse', tools: later } });
    expect(out.text).toBe('All done.');
    expect([calls(browse), calls(search), calls(by(later, 'repo_read')), calls(by(later, 'repo_write')), calls(by(later, 'repo_ship'))]).toEqual([1, 1, 1, 1, 0]);
    expect(fake.requests).toHaveLength(5);
    fake.requests.forEach((req, i) => {
      for (const t of later) expect(offers(req, t.name), `${t.name} in call ${i + 1}`).toBe(i >= 2);
      expect(systemOf(req).split('REPOSITORY WORK').length - 1, `call ${i + 1}`).toBe(i >= 2 ? 1 : 0);
      expect(offers(req, 'repo_browse')).toBe(true);
    });
    expect(systemOf(fake.requests[0])).toMatch(/the tools that read, change and run code come with its answer/);
    expect(out.toolEvents?.map((e) => e.tool)).toEqual(['web_search', 'repo_browse', 'repo_read', 'repo_write']);
  });

  it('stay out while that tool has not answered', async () => {
    const [browse, search, later] = [tool('repo_browse', async () => Promise.reject(new Error('down'))), tool('web_search', async () => ({ content: 'pages' })), others()];
    fake.next = inTurn('web_search', 'repo_browse', 'repo_write');
    await runChat({ ...base, provider, tools: [browse, search], opensLater: { after: 'repo_browse', tools: later } });
    expect(fake.requests.some((req) => offers(req, 'repo_write'))).toBe(false);
    expect(calls(by(later, 'repo_write'))).toBe(0);
  });

  it('make it a long turn when one of them does work, under its second hold', async () => {
    const [browse, later, hold] = [tool('repo_browse', async () => ({ content: 'files' })), others(), vi.fn(async () => 1)];
    let n = 0;
    const [look, work] = [keepGoing('repo_browse', () => ({ repo: 'o/r' }), json), keepGoing('repo_write', () => ({ repo: 'o/r' }), json)];
    fake.next = (req) => ((n += 1) === 1 ? look(req) : work(req));
    await runChat({ ...base, provider, tools: [browse], budget: { holdUsd: 5 }, growsLong: { tools: LONG_TURN_TOOLS, hold }, opensLater: { after: 'repo_browse', tools: later } });
    expect(hold).toHaveBeenCalledOnce();
    expect(calls(browse) + calls(by(later, 'repo_write'))).toBe(LONG_TURN_ROUNDS);
  });

  it('count what they add to every call that follows', async () => {
    const [browse, later, onRound] = [tool('repo_browse', async () => ({ content: 'files' })), others(), vi.fn()];
    const run = async (opens: boolean) => {
      fake.requests = [];
      onRound.mockClear();
      fake.next = inTurn('repo_browse', 'repo_browse');
      return runChat({ ...base, provider, tools: [browse], ...(opens ? { opensLater: { after: 'repo_browse', tools: later } } : {}) });
    };
    // The provider reports no usage here, so the turn is counted from what was sent.
    const [without, withThem] = [await run(false), await run(true)];
    expect(withThem.usage?.promptTokens || 0).toBeGreaterThan(without.usage?.promptTokens || 0);
  });

  it('change nothing in a turn that has none of them', async () => {
    const browse = tool('repo_browse', async () => ({ content: 'files' }));
    fake.next = inTurn('repo_browse');
    await runChat({ ...base, provider, tools: [browse] });
    const [first, second] = fake.requests;
    expect(systemOf(second)).toBe(systemOf(first));
    expect(second.tools).toEqual(first.tools);
  });
});

describe('repository cards and steps', () => {
  it('a run asked for with a commit waits for it; reading beside them does not wait for the run', async () => {
    const order: string[] = [];
    const step = (name: string, ms: number, fail = false) =>
      tool(name, async () => {
        order.push(`${name} starts`);
        await new Promise((resolve) => setTimeout(resolve, ms));
        order.push(`${name} ends`);
        if (fail) throw new Error('no');
        return { content: name };
      });
    let round = 0;
    fake.next = () => {
      round += 1;
      return round > 1 ? { text: 'Done.' } : { toolCalls: ['repo_write', 'repo_run', 'web_search'].map((name) => ({ id: name, name, arguments: '{}' })) };
    };
    const out = await runChat({ ...base, tools: [step('repo_write', 20, true), step('repo_run', 5), step('web_search', 1)] });
    expect(order.indexOf('repo_run starts')).toBeGreaterThan(order.indexOf('repo_write ends'));
    expect(order.indexOf('web_search ends')).toBeLessThan(order.indexOf('repo_write ends'));
    expect(out.toolEvents?.map((e) => [e.tool, e.ok])).toEqual([['repo_write', false], ['repo_run', true], ['web_search', true]]);
  });

  it('a card does not carry the files of the call that made it, and the step says which repository', async () => {
    const write = tool('repo_write', async () => ({ content: 'Committed', artifacts: [{ type: 'github_workspace', data: { repo: 'o/r', branch: 'b', changes: [] } }] }));
    let asked = false;
    fake.next = () => {
      if (asked) return { text: 'Done.' };
      asked = true;
      return { toolCalls: [{ id: 'c1', name: 'repo_write', arguments: JSON.stringify({ repo: 'o/r', message: 'm', files: [{ path: 'a', content: 'whole file' }] }) }] };
    };
    const seen: any[] = [];
    const events: any[] = [];
    const out = await runChat({ ...base, tools: [write], onArtifact: (e) => void seen.push(e), onToolEvent: (e) => void events.push(e) });
    expect(JSON.stringify([out.artifacts, seen])).not.toContain('whole file');
    expect(events[0]).toMatchObject({ tool: 'repo_write', query: 'o/r' });
  });
});

describe('a card shown before its tool is done', () => {
  const run = (status: string) => ({ type: 'github_run', data: { repo: 'o/r', runId: 'r1', status } }) as any;
  /** The model asks for one run, then writes. */
  const once = (): Step => {
    let asked = false;
    return () => {
      if (asked) return { text: 'Done.' };
      asked = true;
      return { toolCalls: [{ id: 'c1', name: 'repo_run', arguments: '{"repo":"o/r"}' }] };
    };
  };
  const runTool = (rest: (turn: ToolTurn) => Promise<{ content: string; artifacts?: any[] }>) => ({
    ...tool('repo_run', async () => ({ content: '' })),
    execute: vi.fn(async (_args: Record<string, unknown>, _signal?: AbortSignal, turn?: ToolTurn) => {
      turn?.announce?.(run('queued'));
      return rest(turn!);
    })
  });

  it('reaches the person at once, and the finished one takes its place', async () => {
    const seen: any[] = [];
    fake.next = once();
    const out = await runChat({
      ...base,
      tools: [runTool(async () => {
        expect(seen.map((e) => e.artifact.data.status)).toEqual(['queued']);
        return { content: 'ok', artifacts: [run('passed')] };
      })],
      onArtifact: (e) => void seen.push(e)
    });
    expect(seen.map((e) => [e.key, e.artifact.data.status])).toEqual([['1:0:0', 'queued'], ['1:0:0', 'passed']]);
    expect(out.artifacts).toEqual([run('passed')]);
    expect(out.artifactKeys).toEqual(['1:0:0']);
  });

  it('stays in the answer when the tool brings no result', async () => {
    fake.next = once();
    const out = await runChat({ ...base, tools: [runTool(async () => { throw new Error('cut off'); })] });
    expect(out.artifacts).toEqual([run('queued')]);
    expect(out.artifactKeys).toEqual(['1:0:0']);
    expect(out.toolEvents?.[0]).toMatchObject({ tool: 'repo_run', ok: false });
  });

  it('comes with the person’s own stop, so a tool can end what it started', async () => {
    const stop = new AbortController();
    fake.next = once();
    let given: AbortSignal | undefined;
    await runChat({ ...base, signal: stop.signal, tools: [runTool(async (turn) => { given = turn.stop; stop.abort(); return { content: 'ok' }; })] }).catch(() => undefined);
    expect(given?.aborted).toBe(true);
  });
});

describe('the guidance', () => {
  const six = ['repo_browse', 'repo_read', 'repo_create', 'repo_write', 'repo_run', 'repo_ship'];
  const system = async (provider: 'openrouter' | 'nvidia', names: string[]) => {
    fake.next = () => ({ text: 'Hi.' });
    await runChat({ ...base, provider, tools: names.map((n) => tool(n, async () => ({ content: '' }))) });
    return String(fake.requests[0].messages.find((m) => m.role === 'system')?.content || '');
  };

  it('comes with the tools that write, on both protocols, once', async () => {
    for (const provider of ['openrouter', 'nvidia'] as const) {
      fake.requests = [];
      const text = await system(provider, six);
      expect(text.split('REPOSITORY WORK').length, provider).toBe(2);
      expect(text).toContain('.devcontainer/devcontainer.json');
      expect(text).toMatch(/Never put a password, key or token/);
    }
  });

  it('is one line with repo_browse alone, and absent otherwise', async () => {
    expect(await system('openrouter', ['repo_browse'])).not.toContain('REPOSITORY WORK');
    expect(repoWorkBlock(['repo_browse'])).toMatch(/shows the user's own GitHub/);
    expect(repoWorkBlock(['repo_browse'])).not.toMatch(/come with its answer/);
    expect(repoWorkBlock(['web_search'], true)).toBe('');
    expect(repoWorkBlock(['web_search'])).toBe('');
  });

  it('is the only place that names GitHub: an ordinary chat hears nothing of it', async () => {
    for (const provider of ['openrouter', 'nvidia'] as const) {
      fake.requests = [];
      expect(await system(provider, ['web_search', 'calendar_agenda']), provider).not.toMatch(/github(?!-flavored)|repo_|repositor|pull request/i);
      fake.requests = [];
      expect(await system(provider, six), provider).toMatch(/In a repository the user allowed, commit to your own branch/);
    }
  });
});
