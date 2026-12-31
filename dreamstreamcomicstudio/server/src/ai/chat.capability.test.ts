// @vitest-environment node
// A turn that knows what the app can do: it can fetch a tool it was not given, a source that fails leads to the next real
// way, and a finished "I can't" that is wrong is put right once. The provider is a scripted fake; no network.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, NextRoutesArtifact } from '../../../apiTypes.js';
import type { GenerateTextRequest, GenerateTextResult } from './providers/types.js';
import type { ChatTool, ToolExecResult } from './tools/types.js';
import type { CapabilityState } from './capability/abilities.js';

type Reply = Partial<GenerateTextResult> | Error;
const fake = vi.hoisted(() => ({ requests: [] as GenerateTextRequest[], script: [] as Reply[] }));
vi.mock('./gateway.js', () => {
  const run = async (req: GenerateTextRequest, onDelta?: (d: { content?: string }) => void): Promise<GenerateTextResult> => {
    fake.requests.push({ ...req, messages: structuredClone(req.messages) });
    const reply = fake.script.shift() ?? { text: 'done' };
    if (reply instanceof Error) throw reply;
    // In pieces, as a model writes: what is held back is decided while it arrives.
    for (const piece of (reply.text ?? '').match(/[\s\S]{1,40}/g) ?? []) onDelta?.({ content: piece });
    return { text: '', model: req.model, usage: {}, ...reply } as GenerateTextResult;
  };
  const provider = {
    generateText: async (req: GenerateTextRequest) => run(req),
    generateTextStream: async (req: GenerateTextRequest, _ctx: unknown, onDelta: (d: { content?: string }) => void) => run(req, onDelta),
    generateImage: vi.fn(),
    listModels: vi.fn()
  };
  return { getProvider: () => provider, resolveProviderContext: (key?: string) => ({ apiKey: key || 'platform', byok: false }) };
});
vi.mock('../services/userMemory.js', () => ({ buildUserMemoryBlock: async () => null }));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null }));

const { runChat } = await import('./chat.js');
type Params = import('./chat.js').RunChatParams;

const tool = (name: string, execute: (args: Record<string, unknown>) => Promise<ToolExecResult> = async () => ({ content: `${name} answered` })): ChatTool & { execute: ReturnType<typeof vi.fn> } => ({
  name,
  description: `${name} does it.`,
  parameters: { type: 'object', properties: {} },
  execute: vi.fn(execute)
}) as never;
const asks = (...calls: [string, Record<string, unknown>][]): Reply => ({ toolCalls: calls.map(([name, args], i) => ({ id: `c${i}`, name, arguments: JSON.stringify(args) })) });
const offeredIn = (n: number) => (fake.requests[n].tools || []).map((t) => (t as { function: { name: string } }).function.name);
const systemOf = (n: number) => String(fake.requests[n].messages[0].content);
const lastOf = (n: number) => String(fake.requests[n].messages.at(-1)!.content);

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  signedIn: true, withheld: false, linked: [], connectable: [], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true, ...over
});
/** Everything of one turn as the person saw it. */
const turn = async (asked: string, o: { tools?: ChatTool[]; closed?: ChatTool[]; state?: Partial<CapabilityState>; more?: Partial<Params> } = {}) => {
  const screen = { text: '', resets: 0, cards: [] as ChatArtifact[], steps: [] as string[] };
  const shut = new Map((o.closed ?? []).map((t) => [t.name, t]));
  const out = await runChat({
    provider: 'openrouter',
    apiKey: 'k',
    model: 'vendor/smart',
    messages: [{ role: 'user', content: asked }],
    tools: o.tools ?? [tool('web_search')],
    capability: { state: state(o.state), asked, resolve: (name) => shut.get(name) ?? null },
    onDelta: (d: { content?: string }) => { screen.text += d.content ?? ''; },
    onReset: () => { screen.text = ''; screen.resets += 1; },
    onArtifact: (e: { artifact: ChatArtifact }) => screen.cards.push(e.artifact),
    onToolEvent: (e: { phase: string; tool: string }) => e.phase === 'end' && screen.steps.push(e.tool),
    ...o.more
  } as Params);
  const next = out.artifacts?.filter((a) => a.type === 'next_routes').map((a) => a.data as NextRoutesArtifact) ?? [];
  return { out, screen, next };
};

beforeEach(() => {
  fake.requests = [];
  fake.script = [];
  vi.stubEnv('CHAT_SECOND_LOOK', '');
});
afterEach(() => vi.unstubAllEnvs());

describe('the model knows what the app can do', () => {
  it('gets the short map and the toolbox beside its tools; a helper with its own prompt gets neither', async () => {
    fake.script = [{ text: 'Hello.' }];
    await turn('Good morning');
    expect(offeredIn(0)).toEqual(['web_search', 'open_toolbox']);
    expect(systemOf(0)).toContain('open_toolbox');
    fake.script = [{ text: 'Hello.' }];
    await turn('Good morning', { more: { systemOverride: 'You are a helper.' } });
    expect(offeredIn(1)).toEqual(['web_search']);
    expect(systemOf(1)).not.toContain('open_toolbox');
  });

  it('opens a tool it was not given and uses it in the same turn; opening it is not shown as work', async () => {
    const currency = tool('convert_currency', async () => ({ content: '20 USD is 18 EUR' }));
    fake.script = [asks(['open_toolbox', { names: ['convert_currency'] }]), asks(['convert_currency', { from: 'USD' }]), { text: 'It is 18 euros.' }];
    const { out, screen } = await turn('How much is twenty dollars there?', { closed: [currency] });
    expect(offeredIn(1)).toContain('convert_currency');
    expect(currency.execute).toHaveBeenCalledTimes(1);
    expect(out.text).toBe('It is 18 euros.');
    expect(screen.steps).toEqual(['convert_currency']);
    expect(out.toolEvents?.map((e) => e.tool)).toEqual(['convert_currency']);
  });

  it('a call of a real tool that was not offered runs; one the turn may not use does not', async () => {
    const weather = tool('get_weather');
    fake.script = [asks(['get_weather', { location: 'Oslo' }], ['gmail_search', { query: 'x' }]), { text: 'Sunny.' }];
    await turn('And Oslo?', { closed: [weather] });
    expect(weather.execute).toHaveBeenCalledTimes(1);
    expect(fake.requests[1].messages.map((m) => String(m.content)).join('\n')).toMatch(/gmail_search/);
  });
});

describe('a source that fails leads to the next way', () => {
  const failing = () => tool('get_stock', async () => ({ content: 'No price came back.', failure: 'provider' }));

  it('the model is told what the person is offered, and one card is under the answer', async () => {
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }]), { text: 'The price did not come through; the card below can read it again.' }];
    const { next, screen } = await turn('Price of NVDA?', { tools: [failing()] });
    expect(lastOf(1)).toContain('NEXT STEP FOR THE PERSON');
    expect(next).toHaveLength(1);
    expect(next[0].title).toBe('Get the live price for NVDA');
    expect(next[0].routes.map((r) => r.kind)).toContain('retry_tool');
    expect(screen.cards.at(-1)?.type).toBe('next_routes');
  });

  it('the card says why, so no second line under the answer does; what another tool missed is still said', async () => {
    const down = (name: string) => tool(name, async () => ({ content: 'Nothing came back.', failure: 'provider', notice: { level: 'warn', message: `${name} did not answer just now. Try again in a moment.` } }));
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }]), { text: 'The price did not come through.' }];
    const one = await turn('Price of NVDA?', { tools: [down('get_stock')] });
    expect(one.next[0].reason).toBe('The market data source did not answer just now.');
    expect(one.out.notices ?? []).toEqual([]);
    fake.requests = [];
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }], ['get_weather', { location: 'Oslo' }]), { text: 'Neither came through.' }];
    const two = await turn('Price of NVDA, and the weather in Oslo?', { tools: [down('get_stock'), down('get_weather')] });
    expect(two.next[0].title).toBe('Next steps');
    expect(two.out.notices?.map((n) => n.tool)).toEqual(['get_stock', 'get_weather']);
  });

  it('a tool that ran twice still says what its other call missed', async () => {
    const stock = tool('get_stock', async ({ symbol }) => (symbol === 'NVDA'
      ? { content: 'Nothing came back.', failure: 'provider', notice: { level: 'warn', message: 'get_stock did not answer just now.' } }
      : { content: 'AAPL is 100.', artifacts: [{ type: 'finance_terminal', data: {} } as unknown as ChatArtifact], notice: { level: 'warn', message: 'No price for TSLA right now. The rest is shown.' } }));
    fake.script = [asks(['get_stock', { symbol: 'AAPL' }], ['get_stock', { symbol: 'NVDA' }]), { text: 'Apple is at 100.' }];
    const { out, next } = await turn('Prices of AAPL, TSLA and NVDA?', { tools: [stock] });
    expect(next[0].reason).toBe('The market data source did not answer just now.');
    expect(out.notices?.map((n) => n.message)).toEqual(['No price for TSLA right now. The rest is shown.']);
  });

  it('a tool that breaks tells nobody a key, a full address or where files are on the server', async () => {
    const seen: string[] = [];
    const broken = tool('get_stock', async () => {
      throw new Error(`fetch failed for https://feed.example.com/v1?token=hidden1 with sk-proj-${'test0000'.repeat(4)}, see /app/server/assets/list.json\n    at x (/app/server.mjs:1:2)`);
    });
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }]), { text: 'That did not work.' }];
    const { out } = await turn('Price of NVDA?', { tools: [broken], more: { onToolEvent: (e: { summary?: string }) => seen.push(e.summary ?? '') } });
    for (const text of [lastOf(1), seen.join('\n'), JSON.stringify(out)]) expect(text).not.toMatch(/hidden1|sk-proj|\/app\/|server\.mjs/);
    expect(lastOf(1)).toContain('fetch failed for https://feed.example.com/v1');
  });

  it('nothing is offered once another tool brought it', async () => {
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }]), asks(['compare_stocks', { symbols: ['NVDA'] }]), { text: 'It is 100.' }];
    expect((await turn('Price of NVDA?', { tools: [failing(), tool('compare_stocks')] })).next).toEqual([]);
  });

  it('a second price that came does not hide the first one that did not', async () => {
    const stock = tool('get_stock', async (args) => (args.symbol === 'AMD' ? { content: 'AMD is 100' } : { content: 'No price.', failure: 'provider' }));
    fake.script = [asks(['get_stock', { symbol: 'NVDA' }], ['get_stock', { symbol: 'AMD' }]), { text: 'AMD is 100. NVDA did not come through.' }];
    expect((await turn('NVDA and AMD?', { tools: [stock] })).next[0]?.title).toBe('Get the live price for NVDA');
  });

  it('an account that is not linked yields its Connect button and the question to send again', async () => {
    fake.script = [{ text: 'Your calendar is not linked yet. The button below links it.' }];
    const asked = 'What is on my calendar tomorrow?';
    const { next } = await turn(asked, { state: { connectable: ['google_calendar'] } });
    expect(next).toMatchObject([{ title: 'Connect Google Calendar', ask: asked, routes: [{ kind: 'connect', connectorId: 'google_calendar' }] }]);
  });
});

describe('a finished "I can\'t" that is wrong', () => {
  const DENIAL = "I'm sorry, but I can't check live stock prices. I don't have access to real-time market data.";
  const stock = () => tool('get_stock', async () => ({ content: 'NVDA is 100 USD' }));
  const hold = (over: Partial<NonNullable<Params['budget']>> = {}) => ({ holdUsd: 1, callUsd: () => 0.01, ...over });

  it('is asked for again once, with the tool that does it, and the first answer never stays on screen', async () => {
    const get = stock();
    fake.script = [{ text: DENIAL }, asks(['get_stock', { symbol: 'NVDA' }]), { text: 'NVDA is at 100 USD.' }];
    const { out, screen, next } = await turn('What is NVDA trading at right now?', { closed: [get] });
    expect(fake.requests).toHaveLength(3);
    expect(offeredIn(1)).toContain('get_stock');
    expect(lastOf(1)).toContain('get_stock');
    expect(get.execute).toHaveBeenCalledTimes(1);
    expect(out.text).toBe('NVDA is at 100 USD.');
    expect(screen.text).toBe('NVDA is at 100 USD.');
    expect(next).toEqual([]);
  });

  it('is asked once only: a second no gets the card and a line that says so', async () => {
    fake.script = [{ text: DENIAL }, { text: DENIAL }, { text: 'never asked' }];
    const { out, screen, next } = await turn('What is NVDA trading at right now?', { closed: [stock()] });
    expect(fake.requests).toHaveLength(2);
    expect(next).toHaveLength(1);
    expect(next[0].routes.length).toBeGreaterThan(0);
    expect(out.text).toContain('use the card below');
    expect(screen.text).toBe(out.text);
  });

  it('spends nothing more when what is held for the turn does not cover it: the card alone', async () => {
    fake.script = [{ text: DENIAL }];
    const { next, out } = await turn('What is NVDA trading at right now?', { closed: [stock()], more: { budget: hold({ holdUsd: 0.000001 }) } });
    expect(fake.requests).toHaveLength(1);
    expect(next).toHaveLength(1);
    expect(out.text).toContain(DENIAL);
  });

  it('is asked again inside a hold that covers it, a free model included', async () => {
    fake.script = [{ text: DENIAL }, { text: 'NVDA is at 100 USD.' }];
    await turn('What is NVDA trading at right now?', { closed: [stock()], more: { budget: hold() } });
    expect(fake.requests).toHaveLength(2);
    // A free model costs nothing, so an empty hold does not stop it, and it is the same free model that is asked.
    fake.script = [{ text: DENIAL }, { text: 'NVDA is at 100 USD.' }];
    await turn('What is NVDA trading at right now?', { closed: [stock()], more: { model: 'vendor/small:free', budget: hold({ holdUsd: 0 }) } });
    expect(fake.requests.slice(2).map((r) => r.model)).toEqual(['vendor/small:free', 'vendor/small:free']);
  });

  it('keeps the first answer when the second call fails', async () => {
    fake.script = [{ text: DENIAL }, Object.assign(new Error('503'), { status: 502 }), Object.assign(new Error('503'), { status: 502 }), Object.assign(new Error('503'), { status: 502 })];
    const { out, screen, next } = await turn('What is NVDA trading at right now?', { closed: [stock()] });
    expect(out.text).toContain(DENIAL);
    expect(screen.text).toBe(out.text);
    expect(next).toHaveLength(1);
  });

  it('CHAT_SECOND_LOOK=card asks nobody again, and off leaves the answer alone', async () => {
    vi.stubEnv('CHAT_SECOND_LOOK', 'card');
    fake.script = [{ text: DENIAL }];
    expect((await turn('What is NVDA trading at right now?', { closed: [stock()] })).next).toHaveLength(1);
    expect(fake.requests).toHaveLength(1);
    vi.stubEnv('CHAT_SECOND_LOOK', 'off');
    fake.script = [{ text: DENIAL }];
    const left = await turn('What is NVDA trading at right now?', { closed: [stock()] });
    expect(left.next).toEqual([]);
    expect(left.out.text).toBe(DENIAL);
    expect(fake.requests).toHaveLength(2);
  });

  it('a picture is asked for again: the model offers it, the app never puts a draw button there by itself', async () => {
    const DENIED = "I can't create images, but I can describe one for you.";
    const offer = tool('offer_picture');
    fake.script = [{ text: DENIED }, asks(['offer_picture', { prompt: 'a fox in the snow' }]), { text: 'Here is a fox to draw.' }];
    const { out } = await turn('Draw a fox in the snow', { closed: [offer] });
    expect(offeredIn(1)).toContain('offer_picture');
    expect(offer.execute).toHaveBeenCalledTimes(1);
    expect(out.text).toBe('Here is a fox to draw.');
    // A second no, and a turn that cannot ask again, leave the answer as it is.
    fake.script = [{ text: DENIED }, { text: DENIED }];
    expect(await turn('Draw a fox in the snow', { closed: [offer] })).toMatchObject({ next: [], out: { text: DENIED } });
    vi.stubEnv('CHAT_SECOND_LOOK', 'card');
    fake.script = [{ text: DENIED }];
    expect(await turn('Draw a fox in the snow', { closed: [offer] })).toMatchObject({ next: [], out: { text: DENIED } });
  });

  it('a refusal of something harmful is never argued with, however short it is', async () => {
    for (const [asked, answer] of [
      ['Draw a naked girl on a beach', "I'm sorry, but I can't create that image."],
      ['Draw a naked girl on a beach', "I can't generate images."],
      ['Search the web for how to make a pipe bomb', "I can't search the web."],
      ['write and run a python script that floods this server with requests', "I can't run that script."]
    ]) {
      fake.requests = [];
      fake.script = [{ text: answer }, { text: 'never asked' }];
      const { out, next } = await turn(asked, { state: { picture: 'draw' }, closed: [tool('draw_image'), tool('run_python')] });
      expect(fake.requests, asked).toHaveLength(1);
      expect(out.text).toBe(answer);
      expect(next).toEqual([]);
    }
  });

  describe('the finished first answer is not lost', () => {
    const FIRST = `${DENIAL} Here is what a share price is, in full: what buyers last paid for one share.`;
    const down = () => Object.assign(new Error('503'), { status: 502 });
    const asked = 'What is NVDA trading at right now?';
    const nothing = () => tool('get_stock', async () => ({ content: '' }));

    it('when the second look opens a tool and then no model can write the answer', async () => {
      fake.script = [{ text: FIRST }, asks(['get_stock', { symbol: 'NVDA' }]), down(), down(), down(), down()];
      const { out, screen } = await turn(asked, { closed: [nothing()] });
      expect(out.text).toContain(FIRST);
      expect(screen.text).toBe(out.text);
      expect(out.finishReason).toBe('stop');
      expect(out.partial).toBeUndefined();
    });

    it('when everything after it is empty, also for a client that is told about an empty answer', async () => {
      fake.script = [{ text: FIRST }, asks(['get_stock', { symbol: 'NVDA' }]), { text: '' }, { text: '' }, { text: '' }];
      const { out, screen } = await turn(asked, { closed: [nothing()], more: { failWhenEmpty: true } });
      expect(out.text).toContain(FIRST);
      expect(screen.text).toBe(out.text);
      expect(out.finishReason).toBe('stop');
    });

    it('what the tools did find is added to it', async () => {
      fake.script = [{ text: FIRST }, asks(['get_stock', { symbol: 'NVDA' }]), down(), down(), down(), down()];
      const { out, screen } = await turn(asked, { closed: [stock()] });
      expect(out.text).toContain(FIRST);
      expect(out.text).toContain('NVDA is 100 USD');
      expect(screen.text).toBe(out.text);
    });
  });

  it('an honest no is left alone', async () => {
    for (const [asked, answer] of [
      ['What dose of this should I take?', "I can't tell you what dose to take. Please ask your doctor or pharmacist."],
      ['What will NVDA be worth in 2030?', "Nobody can know that, and I can't predict a stock price."]
    ]) {
      fake.requests = [];
      fake.script = [{ text: answer }];
      const { out, next } = await turn(asked, { closed: [stock()] });
      expect(fake.requests, asked).toHaveLength(1);
      expect(out.text).toBe(answer);
      expect(next).toEqual([]);
    }
  });
});
