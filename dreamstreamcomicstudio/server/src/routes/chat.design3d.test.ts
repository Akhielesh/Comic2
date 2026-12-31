// @vitest-environment node
// The chat route's half of 3D designs: prepareChat reads the design the page sent back (ChatRequest.design3d) as
// data, puts it on the tool context so build_3d_design changes it part by part, and makes sure the tool is on the
// table on a design turn (a design in the chat, or a message that asks for one). The CHAT_3D_DESIGN switch
// (off | admins | all) decides who gets any of it.
// No model and no network: prepareChat only prepares the turn; its lookups are faked (as chat.platformDocs.test.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';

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
vi.mock('../connectors/store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../connectors/store.js')>()),
  listConnections: async () => [],
  getActiveConnection: async () => null
}));
vi.mock('../connectors/retrieval.js', () => ({ buildConnectorContextBlock: async () => null, retrieveItems: async () => [] }));
vi.mock('../services/modelCatalog.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/modelCatalog.js')>();
  const model = (id: string, free = false) => ({
    id,
    name: id,
    supportsImageOutput: false,
    outputModalities: ['text'],
    inputModalities: ['text'],
    supportedParameters: ['tools', 'temperature'],
    costClass: free ? 'free_verified' : 'paid',
    pricing: free
      ? { promptPerToken: 0, completionPerToken: 0, imagePerImage: 0, requestFlat: 0 }
      : { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 }
  });
  return {
    ...actual,
    // The route's own fast default is priced under the id the code uses (read lazily, at call time).
    getCatalog: async () => {
      const { OPENROUTER_TEXT_MODEL } = await import('../config.js');
      return {
        models: [model('vendor/chat'), model('vendor/smart'), model('vendor/free:free', true), model(OPENROUTER_TEXT_MODEL)],
        fetchedAt: Date.now(),
        degraded: false
      };
    }
  };
});
vi.mock('../ai/autoRouter.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../ai/autoRouter.js')>()),
  pickSmartChatModel: async () => 'vendor/smart'
}));
// The role lookup: admin-1 is an admin, everyone else is not.
vi.mock('../services/rbac.js', () => ({
  isBootstrapAdminEmail: () => false,
  getUserRoles: vi.fn(async (id: string) => (id === 'admin-1' ? ['admin'] : [])),
  resolveAccessProfile: vi.fn(async ({ userId }: { userId: string }) => {
    const isAdmin = userId === 'admin-1';
    return { isAdmin, isModerator: isAdmin, isResearcher: isAdmin, bootstrapAdmin: false, roles: isAdmin ? ['admin'] : [] };
  })
}));

import type { Design3DArtifact } from '../../../apiTypes.js';
import { DESIGN3D_ARTIFACT_TYPE, DESIGN3D_TOOL_NAME, DESIGN_LIMITS } from '../../../shared/design3d/index.js';
const { prepareChat, is3DDesignIntent } = await import('./chat.js');
const { OPENROUTER_TEXT_MODEL } = await import('../config.js');

// What the page sends back: the newest design_3d card's scene.
const SEAT = { id: 'seat', name: 'Seat', kind: 'cylinder', radius: 160, height: 30, material: 'plywood', note: 'Where you sit.' };
const LEG = { id: 'leg', name: 'Leg', kind: 'cylinder', radius: 15, height: 420, material: 'wood', attach: { to: 'seat', face: 'bottom', offset: [110, 0, 0] }, repeat: { type: 'radial', count: 3 } };
const STOOL = { title: 'Three-leg stool', units: 'mm', version: 2, parts: [SEAT, LEG] };

const PLAIN = 'Rewrite this paragraph so it is shorter and friendlier.';
const FOLLOW_UP = 'Make the legs a bit longer.';
const ASKS_FOR_ONE = 'Design a desk lamp for my reading corner.';

type Body = Record<string, unknown>;
const fakeReq = (userId: string | null, text: string, body: Body = {}, headers: Record<string, string> = {}) => ({
  body: { model: 'vendor/chat', messages: [{ role: 'user', content: text }], ...body },
  ...(userId ? { user: { id: userId, email: `${userId}@example.com` } } : {}),
  apiKeys: { providerKeys: { openrouter: { key: 'sk-platform', byok: false } } },
  header: (name: string) => headers[name],
  headers: {},
  path: '/api/chat'
});

const prepared = async (userId: string | null, text: string, body?: Body, headers?: Record<string, string>) => {
  const r = await prepareChat(fakeReq(userId, text, body, headers));
  if (!('prepared' in r)) throw new Error(`prepareChat refused: ${JSON.stringify(r.error)}`);
  return r.prepared;
};
const designTool = (p: { tools: { name: string }[] }) => p.tools.find((t) => t.name === DESIGN3D_TOOL_NAME) as (typeof p.tools)[number] & {
  description: string;
  execute: (args: Record<string, unknown>) => Promise<{ content: string; artifacts?: { type: string; data: unknown }[] }>;
} | undefined;

afterEach(() => vi.unstubAllEnvs());

describe('is3DDesignIntent: a message that asks for a physical thing in 3D', () => {
  it('fires on the words for it', () => {
    for (const text of [
      'Make a 3D model of a phone stand',
      'can you show this in 3-D?',
      'a three-dimensional view of the bracket please',
      'turn it into a hologram',
      'I want a holographic view, like in the movies',
      'show an exploded view',
      'I need a CAD model of this',
      'can you do this in CAD?',
      // Named as what is wanted, with no verb at all.
      '3D model of a drone',
      'exploded view of a gearbox',
      'a delta-wing drone in 3D',
      'what would this look like in 3D?',
      // A question that is still a request.
      'How do I make a 3D model of my house?'
    ]) {
      expect(is3DDesignIntent(text), text).toBe(true);
    }
  });

  it('the words alone are not a request: a question about the subject stays an ordinary turn', () => {
    for (const text of [
      'How does 3D printing work?',
      'what is the best 3D printer under 300 dollars',
      'which 3D movies are out this week',
      'is Avatar better in 3D?',
      'How do holograms work?',
      'Can you explain how holograms work?',
      'who invented the hologram',
      'what is an exploded view?',
      'what does CAD stand for?',
      'what is 3D design?',
      'I want to learn 3D modelling',
      'recommend a CAD program for beginners',
      'show me how 3D rendering works',
      '3D'
    ]) {
      expect(is3DDesignIntent(text), text).toBe(false);
    }
  });

  it('fires on a making verb followed by a thing you could hold', () => {
    for (const text of [
      ASKS_FOR_ONE,
      'help me build a quadcopter that carries a camera',
      'I am prototyping a headset for kids',
      'mock up a water bottle with a wide lid',
      'sketch a chair with three legs',
      'visualise a gearbox with four gears',
      'Build me a rocket engine',
      'I need a design for an enclosure that fits a Raspberry Pi',
      // What it is told about a thing does not hide the thing.
      'design a drone that uses machine learning to avoid trees'
    ]) {
      expect(is3DDesignIntent(text), text).toBe(true);
    }
  });

  it('stays quiet on everyday chat, money, software and writing', () => {
    for (const text of [
      '',
      PLAIN,
      // A follow-up names nothing: the design the page sends back is what makes it a design turn.
      FOLLOW_UP,
      'convert 100 USD to CAD',
      'what is the price of a Model 3 in CAD',
      'which phone model should I buy',
      'what model of headset is best for calls',
      'how is the build quality of this keyboard',
      // Nouns that usually mean something else are not listed.
      'help me design a table for the quarterly numbers',
      'build a machine learning model in Python',
      'design a search engine for my docs',
      'model housing prices for Toronto',
      'build a car rental website',
      'build an app to track my bike rides',
      'build a drone delivery dashboard',
      'design a logo for my robot company',
      'sketch a story about a robot who learns to paint',
      'explain how a jet engine works',
      // The verb and the thing are in different sentences.
      'The design is done. My car is at the garage.'
    ]) {
      expect(is3DDesignIntent(text), text).toBe(false);
    }
  });
});

describe('chat route: build_3d_design on a design turn', () => {
  it('a plain turn does not get the tool', async () => {
    const p = await prepared('user-1', PLAIN);
    expect(designTool(p)).toBeUndefined();
  });

  it('a message that asks for a 3D model gets it, with the guide alone', async () => {
    const p = await prepared('user-1', ASKS_FOR_ONE);
    const tool = designTool(p);
    expect(tool).toBeDefined();
    expect(tool!.description).not.toContain('The design in this chat now');
    const out = await tool!.execute({ title: 'Desk lamp', parts: [{ id: 'base', name: 'Base', kind: 'cylinder', radius: 80, height: 20, material: 'steel' }] });
    expect(out.artifacts?.[0].type).toBe(DESIGN3D_ARTIFACT_TYPE);
    expect((out.artifacts![0].data as Design3DArtifact).version).toBe(1);
  });

  it('a design sent with the message reaches the tool, which changes it part by part', async () => {
    // The message matches none of the tool's keywords: the design in the request is what puts it on the table.
    const p = await prepared('user-1', FOLLOW_UP, { design3d: STOOL });
    const tool = designTool(p);
    expect(tool).toBeDefined();
    expect(tool!.description).toContain('Three-leg stool');
    expect(tool!.description).toContain('"id":"leg"');
    const out = await tool!.execute({ parts: [{ ...LEG, height: 480 }] });
    const card = out.artifacts![0].data as Design3DArtifact;
    expect(card.version).toBe(3);
    expect(card.changed).toEqual(['leg']);
    expect(card.parts.map((part) => part.id)).toEqual(['seat', 'leg']);
  });

  it('a signed-out turn with nothing but a design still carries it', async () => {
    const p = await prepared(null, FOLLOW_UP, { design3d: STOOL });
    expect(designTool(p)?.description).toContain('Three-leg stool');
  });

  it('a page or a game stays a page, in 3D too: the tool waits in the spare list', async () => {
    for (const [text, design3d] of [['Build me a 3D racing game', undefined], ['Make a website for this stool', STOOL], ['Make a presentation about my 3D printed stool', STOOL]] as const) {
      const p = await prepared('user-1', text, { design3d });
      expect(designTool(p), text).toBeUndefined();
      expect(p.website ?? p.slides, text).toMatchObject({ mode: 'new' });
      expect(p.spareTools?.map((t) => t.name), text).toContain(DESIGN3D_TOOL_NAME);
    }
  });

  it('beside a design, words about the object stay with the object', async () => {
    for (const text of ['Make it so I can rotate the seat', 'Make a knob you can spin', 'Create a hinge so you can click it shut', 'Design the lower deck', 'Make a flight deck on top']) {
      const p = await prepared('user-1', text, { design3d: STOOL });
      expect(designTool(p)?.description, text).toContain('Three-leg stool');
      expect([p.website ?? null, p.slides ?? null], text).toEqual([null, null]);
    }
    // A page or slides by name are still what they are.
    expect((await prepared('user-1', 'Make a landing page for it', { design3d: STOOL })).website).toMatchObject({ mode: 'new' });
    expect((await prepared('user-1', 'Make a deck about how it is made', { design3d: STOOL })).slides).toMatchObject({ mode: 'new' });
  });

  it('a model of a thing is a design, not a page', async () => {
    for (const text of ['Make a 3D model of a chess piece', 'Make an interactive 3D model of an engine', 'Design a phone case in 3D', 'Make a 3D model of a drone I can rotate', 'Design a drone I can fly indoors']) {
      const p = await prepared('user-1', text);
      expect(designTool(p), text).toBeDefined();
      expect(p.website ?? null, text).toBeNull();
    }
  });

  it('stays within the cap, ahead of what the keyword router picked', async () => {
    // A trip question fills the menu with the travel toolkit; the design tool is still there, and nothing overflows.
    const p = await prepared('user-1', 'Plan a trip to Lisbon in May with flights to Porto, the weather, a map and places to eat', { design3d: STOOL });
    const builtin = p.tools.map((t) => t.name);
    expect(builtin).toContain(DESIGN3D_TOOL_NAME);
    expect(builtin).toContain('plan_trip');
    expect(builtin.length).toBeLessThanOrEqual(14);
    expect(new Set(builtin).size).toBe(builtin.length);
  });

  it('what is not a design is ignored: the turn is prepared as if nothing was sent', async () => {
    const tooLong = { ...STOOL, parts: [{ ...SEAT, note: 'x'.repeat(DESIGN_LIMITS.requestChars) }, LEG] };
    for (const design3d of ['a stool', 42, [], {}, { title: 'Empty', parts: [] }, { parts: 'seat' }, tooLong]) {
      const p = await prepared('user-1', FOLLOW_UP, { design3d });
      expect(designTool(p), JSON.stringify(design3d).slice(0, 40)).toBeUndefined();
    }
    // With a message that asks for one the tool is offered, starting from nothing.
    const p = await prepared('user-1', ASKS_FOR_ONE, { design3d: 'a stool' });
    expect(designTool(p)?.description).not.toContain('The design in this chat now');
  });

  it('a free turn keeps the tool: it calls no model and costs nothing beyond the turn', async () => {
    const pinnedFree = await prepared('user-1', FOLLOW_UP, { model: 'vendor/free:free', design3d: STOOL });
    expect(pinnedFree.model).toBe('vendor/free:free');
    expect(designTool(pinnedFree)?.description).toContain('Three-leg stool');
    const freeOnly = await prepared('user-1', ASKS_FOR_ONE, { model: 'vendor/free:free' }, { 'X-Free-Only': 'true' });
    expect(freeOnly.noPaidRetry).toBe(true);
    expect(designTool(freeOnly)).toBeDefined();
  });

  it('a design turn leads with the strong model even when the message reads like a quick question', async () => {
    const QUICK = 'Can you make the legs longer?';
    // Without a design the same words are a fast-lane question: the fast default.
    const plain = await prepared('user-1', QUICK, { model: undefined });
    expect(plain.model).toBe(OPENROUTER_TEXT_MODEL);
    const withDesign = await prepared('user-1', QUICK, { model: undefined, design3d: STOOL });
    expect(withDesign.model).toBe('vendor/smart');
    expect(designTool(withDesign)).toBeDefined();
    const asks = await prepared('user-1', 'Can you design a quadcopter for me?', { model: undefined });
    expect(asks.model).toBe('vendor/smart');
  });
});

describe('chat route: the CHAT_3D_DESIGN switch', () => {
  it('someone left out does not find it in the spare list either', async () => {
    vi.stubEnv('CHAT_3D_DESIGN', 'admins');
    const names = async (user: string) => (await prepared(user, PLAIN)).spareTools?.map((t) => t.name) ?? [];
    expect(await names('admin-1')).toContain(DESIGN3D_TOOL_NAME);
    expect(await names('user-1')).not.toContain(DESIGN3D_TOOL_NAME);
  });

  it('off: never offered, and a design in the request is ignored, for an admin too', async () => {
    vi.stubEnv('CHAT_3D_DESIGN', 'off');
    for (const user of ['user-1', 'admin-1']) {
      expect(designTool(await prepared(user, 'Make a 3D model of a phone stand', { design3d: STOOL }))).toBeUndefined();
      expect(designTool(await prepared(user, FOLLOW_UP, { design3d: STOOL }))).toBeUndefined();
    }
    // Nothing else about the turn changes: the quick question is a quick question again.
    const quick = await prepared('user-1', 'Can you make the legs longer?', { model: undefined, design3d: STOOL });
    expect(quick.model).toBe(OPENROUTER_TEXT_MODEL);
  });

  it('admins: an admin gets it with the design; everyone else is left out', async () => {
    vi.stubEnv('CHAT_3D_DESIGN', 'admins');
    expect(designTool(await prepared('admin-1', FOLLOW_UP, { design3d: STOOL }))?.description).toContain('Three-leg stool');
    expect(designTool(await prepared('admin-1', ASKS_FOR_ONE))).toBeDefined();
    for (const user of ['user-1', null]) {
      expect(designTool(await prepared(user, 'Make a 3D model of a phone stand', { design3d: STOOL }))).toBeUndefined();
    }
  });

  it('an agent of the person’s own keeps the tool only where the switch admits them', async () => {
    const customAgents = [{ id: 'maker', name: 'Maker', systemPrompt: 'You design physical products.', toolNames: [DESIGN3D_TOOL_NAME, 'web_search'] }];
    const toolsOf = (p: { customAgents: { toolNames: string[] }[] }) => p.customAgents.map((a) => a.toolNames);
    expect(toolsOf(await prepared('user-1', PLAIN, { customAgents }))).toEqual([[DESIGN3D_TOOL_NAME, 'web_search']]);
    vi.stubEnv('CHAT_3D_DESIGN', 'admins');
    expect(toolsOf(await prepared('user-1', PLAIN, { customAgents }))).toEqual([['web_search']]);
    expect(toolsOf(await prepared('admin-1', PLAIN, { customAgents }))).toEqual([[DESIGN3D_TOOL_NAME, 'web_search']]);
    vi.stubEnv('CHAT_3D_DESIGN', 'off');
    expect(toolsOf(await prepared('admin-1', PLAIN, { customAgents }))).toEqual([['web_search']]);
  });
});
