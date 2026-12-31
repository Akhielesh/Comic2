// @vitest-environment node
// Which tools and pictures a turn can reach (ai/tools/moreTools.ts): everything the app has, a few on the table and the
// rest named, minus what a rule withholds (connected accounts, free models, pictures without a key of their own).
// No model and no network: prepareChat only prepares the turn; its lookups are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseAdmin: () => {
    throw new Error('no database in tests');
  }
}));
vi.mock('../services/mcpRegistry.js', () => ({ enabledMcpConfigs: async () => [] }));
const world = vi.hoisted(() => ({ mcp: [] as string[], connections: [] as { connector_id: string; status: string }[] }));
vi.mock('../ai/tools/mcpClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/tools/mcpClient.js')>()),
  buildMcpTools: async () => world.mcp.map((name) => ({ name, description: name, parameters: { type: 'object', properties: {} }, execute: async () => ({ content: '' }) }))
}));
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => world.connections,
  getActiveConnection: async () => null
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
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null, retrieveItems: async () => [] }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const model = (id: string) => ({
    id,
    name: id,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools', 'temperature'],
    costClass: 'paid',
    pricing: { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 }
  });
  return { ...actual, getCatalog: async () => ({ models: [model('vendor/chat'), model('vendor/free:free')], fetchedAt: Date.now(), degraded: false }) };
});

import { ROUTABLE_TOOL_NAMES } from '../../../toolCatalog.js';
import { isConnectorToolName } from '../ai/privacy/connectorData.js';
import { pictureAddress } from '../../../shared/pagePictures.js';
import { buildRule, websiteGuidance } from '../ai/studio/websiteGuidance.js';
import { makeMoreTools } from '../ai/tools/moreTools.js';
import { __setMeteringEnabledForTests } from '../services/platformAllowance.js';
const { freeModelsOnlyPlan, preparedInputTokens, prepareChat } = await import('./chat.js');

const PAGE = '<!doctype html>\n<html lang="en"><head><title>Pho</title></head><body><h1>Pho</h1></body></html>';
const SITE = 'make me a website for my pho restaurant';
type Said = { role: 'user' | 'assistant'; content: unknown; pictures?: unknown };
const prepared = async (said: string | Said[], { keys = {}, freeOnly, ...body }: Record<string, unknown> = {}) => {
  const r = await prepareChat({
    body: { model: 'vendor/chat', clientContext: { savesBoards: true }, messages: typeof said === 'string' ? [{ role: 'user', content: said }] : said, ...body },
    user: { id: 'u-1', email: 'u-1@example.com' },
    apiKeys: { providerKeys: { openrouter: { key: 'sk-platform', byok: false } }, ...(keys as object) },
    header: (name: string) => (freeOnly && name === 'X-Free-Only' ? 'true' : undefined),
    path: '/api/chat'
  });
  if (!('prepared' in r)) throw new Error(`prepareChat refused: ${JSON.stringify(r.error)}`);
  return r.prepared;
};
const names = (tools: { name: string }[] | undefined) => (tools ?? []).map((t) => t.name);

beforeEach(() => {
  world.mcp = [];
  world.connections = [];
});
afterEach(() => __setMeteringEnabledForTests(null));

describe('every tool is within reach', () => {
  it.each(['what is a good name for a cat with one eye', SITE, 'make slides about our launch'])('on the table or one step away: %s', async (said) => {
    const p = await prepared(said);
    const all = [...names(p.tools), ...names(p.spareTools)];
    expect(names(p.tools).length).toBeLessThanOrEqual(14);
    expect(new Set(all).size).toBe(all.length);
    // Paused for everyone (tools/registry.ts resolveTools). When Python is back, take it off this list and made_files out
    // of DEVELOPER_ONLY (components/chat/gallery/widgetCopy.ts).
    const paused = ['run_python'];
    expect(ROUTABLE_TOOL_NAMES.filter((n) => !isConnectorToolName(n) && !all.includes(n))).toEqual(paused);
    expect(all).toContain('deep_research');
  });

  it('a greeting carries no list', async () => {
    expect((await prepared('hi')).spareTools).toBeUndefined();
  });

  it("keeps the tools of a person's own servers that did not fit", async () => {
    world.mcp = Array.from({ length: 40 }, (_, i) => `mcp_shop_action_${i}`);
    const p = await prepared('list my shop orders', { mcpServers: [{ id: 'shop', name: 'Shop', url: 'https://shop.example/mcp' }] });
    const all = [...names(p.tools), ...names(p.spareTools)];
    expect(world.mcp.filter((n) => !all.includes(n))).toEqual([]);
    expect(all).toContain('web_search');
  });
});

describe('connected accounts', () => {
  it('are named only to someone who connected one', async () => {
    const without = await prepared(SITE);
    expect([...names(without.tools), ...names(without.spareTools)].filter(isConnectorToolName)).toEqual([]);
    world.connections = [{ connector_id: 'gmail', status: 'active' }];
    const withOne = await prepared(SITE);
    expect(withOne.connectorPrivacy?.connectorData).toBe(true);
    expect(names(withOne.spareTools).filter(isConnectorToolName).length).toBeGreaterThan(0);
  });

  it('never on a free model, nor when a paid turn moves to one', async () => {
    world.connections = [{ connector_id: 'gmail', status: 'active' }];
    world.mcp = ['mcp_nango_list_records'];
    const free = await prepared(SITE, { model: 'vendor/free:free', mcpServers: [{ id: 'n', name: 'n', url: 'https://n.example/mcp' }] });
    expect([...names(free.tools), ...names(free.spareTools)].filter((n) => isConnectorToolName(n) || n.startsWith('mcp_nango'))).toEqual([]);
    const moved = await freeModelsOnlyPlan({ ...(await prepared(SITE)), fallbackModels: ['vendor/free:free'] });
    expect(moved!.spareTools!.length).toBeGreaterThan(20);
    expect(names(moved!.spareTools).filter((n) => isConnectorToolName(n) || n === 'deep_research' || n === 'delegate_tasks')).toEqual([]);
  });
});

describe('a new page', () => {
  it('starts with facts and pictures, and without cards that would stay outside it', async () => {
    const p = await prepared(SITE);
    expect(names(p.tools)).toEqual(expect.arrayContaining(['web_search', 'read_url', 'image_search']));
    expect(names(p.tools).filter((n) => /^(render_|show_|build_|play_game|ask_user)/.test(n))).toEqual([]);
    expect(names(p.spareTools)).toContain('render_chart');
  });

  it('also gets the tools its subject asks for', async () => {
    expect(names((await prepared('make a website with the weather in Lisbon this week')).tools)).toContain('get_weather');
  });
});

describe('pictures drawn for a page or slides', () => {
  const own = { keys: { geminiKey: 'theirs', geminiByok: true } };

  it("come from the person's own key", async () => {
    expect(names((await prepared(SITE, own)).tools)).toContain('generate_image');
    expect(names((await prepared('make slides about our launch', own)).tools)).toContain('generate_image');
  });

  it("never from the platform's key for someone on a usage budget", async () => {
    __setMeteringEnabledForTests(true);
    const p = await prepared(SITE, { keys: { geminiKey: 'platform', geminiByok: false } });
    expect([...names(p.tools), ...names(p.spareTools)]).not.toContain('generate_image');
  });

  it('nor for anyone else: nobody asked for these pictures', async () => {
    __setMeteringEnabledForTests(false);
    const p = await prepared(SITE, { keys: { geminiKey: 'platform', geminiByok: false } });
    expect([...names(p.tools), ...names(p.spareTools)]).not.toContain('generate_image');
  });

  it('are not offered without one, nor on free models only', async () => {
    const none = await prepared(SITE);
    expect([...names(none.tools), ...names(none.spareTools)]).not.toContain('generate_image');
    const free = await prepared(SITE, { ...own, freeOnly: true });
    expect([...names(free.tools), ...names(free.spareTools)]).not.toContain('generate_image');
  });

  it('for a change, the tool waits until it is needed', async () => {
    const p = await prepared([{ role: 'user', content: SITE }, { role: 'assistant', content: `Here.\n\n\`\`\`html\n${PAGE}\n\`\`\`` }, { role: 'user', content: 'make the title bigger' }], own);
    expect(names(p.tools)).not.toContain('generate_image');
    expect(names(p.spareTools)).toContain('generate_image');
  });
});

describe('pictures of the chat', () => {
  const SHOP = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg';

  it('are named to a build, and to nothing else', async () => {
    const said: Said[] = [
      { role: 'user', content: 'draw a logo' },
      { role: 'assistant', content: 'Here is the logo.', pictures: [{ id: '0a1b2c3d', title: 'a red logo' }] },
      { role: 'user', content: [{ type: 'text', text: SITE }, { type: 'image_url', image_url: { url: SHOP } }] }
    ];
    expect((await prepared(said)).pictures?.map((x) => x.address)).toEqual(['picture:0a1b2c3d', pictureAddress(SHOP)]);
    expect((await prepared([...said.slice(0, 2), { role: 'user', content: 'what does the red stand for?' }])).pictures).toBeUndefined();
  });
});

describe('files of one message', () => {
  const file = (name: string, text: string) => ({ name, mimeType: 'text/plain', dataUri: `data:text/plain;base64,${Buffer.from(text).toString('base64')}` });

  it('each have a name of their own, because Python opens them by name', async () => {
    const p = await prepared('join these', { attachments: [file('image.png', 'a'), file('image.png', 'b'), file('image-2.png', 'c'), file('notes', 'd'), file('notes', 'e')] });
    expect(p.attachments.map((a) => a.name)).toEqual(['image.png', 'image-2.png', 'image-2-2.png', 'notes', 'notes-2']);
    expect(new Set(p.attachments.map((a) => a.dataUri)).size).toBe(5);
  });
});

describe('a long chat', () => {
  const site = (title: string) => ({ role: 'assistant' as const, content: `Here.\n\n\`\`\`html\n${PAGE.replaceAll('Pho', title)}\n\`\`\`` });
  const talk = Array.from({ length: 50 }, (_, i): Said => ({ role: i % 2 ? 'assistant' : 'user', content: i % 2 ? `a${i}` : `what is ${i}` }));
  const two: Said[] = [{ role: 'user', content: 'make a snake game' }, site('Viper'), { role: 'user', content: 'now build a website for a bakery' }, site('Crumb')];

  it.each([
    ['the older of two pages, when it is named', [...two, ...talk], 'make the snake faster', 'Viper'],
    ['the newest, when none is', [...two, ...talk], 'make it green', 'Crumb'],
    ['the older one, when only that one is far back', [...two.slice(0, 2), ...talk, ...two.slice(2)], 'make the snake faster', 'Viper'],
    ['the version before, for an undo', [...two.slice(0, 2), { role: 'user', content: 'bluer' }, site('Viper Blue'), ...talk], 'undo that', 'Viper']
  ] as [string, Said[], string, string][])('changes %s', async (_which, chat, text, title) => {
    const p = await prepared([...chat, { role: 'user', content: text }]);
    expect(p.website?.page).toContain(`<title>${title}</title>`);
    expect(p.messages.filter((m) => String(m.content).includes('<html'))).toHaveLength(1);
  });
});

describe('the size of the first call', () => {
  it('counts the rules for what is being built and the list of the other tools', async () => {
    const p = await prepared(SITE);
    const onTable = new Set([...names(p.tools), 'more_tools']);
    const rules = websiteGuidance(p.website!, SITE, onTable).length - buildRule(onTable).length;
    expect(preparedInputTokens(p) - preparedInputTokens({ ...p, website: undefined })).toBeGreaterThanOrEqual(Math.floor(rules / 4));
    const list = makeMoreTools(p.spareTools!, () => undefined).description.length;
    expect(preparedInputTokens(p) - preparedInputTokens({ ...p, spareTools: undefined })).toBeGreaterThanOrEqual(Math.floor(list / 4));
    const deck = await prepared('make slides about our launch');
    expect(preparedInputTokens(deck)).toBeGreaterThan(preparedInputTokens({ ...deck, slides: undefined }) + 500);
  });
});
