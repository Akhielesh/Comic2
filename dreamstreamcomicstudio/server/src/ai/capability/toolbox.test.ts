// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { ChatTool } from '../tools/types.js';
import type { CapabilityState } from './abilities.js';
import { MAX_TURN_TOOLS, TOOLBOX_OPENS, makeToolbox, toolsForNeed, withinTurnLimit } from './toolbox.js';

const state = (over: Partial<CapabilityState> = {}): CapabilityState => ({
  signedIn: true, withheld: false, linked: [], connectable: ['gmail', 'google_calendar'], picture: 'offer', readsAccounts: true, boards: true, drafts: false, design3d: true, ...over
});
const tool = (name: string): ChatTool => ({ name, description: `${name} does one thing. And another.`, parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }, execute: vi.fn(async () => ({ content: 'ok' })) });

/** A turn that may use everything but the names in `closed`. */
const open = (over: { state?: Partial<CapabilityState>; closed?: string[]; offered?: string[]; asText?: boolean } = {}) => {
  const added: string[] = [];
  const offered = new Set(over.offered ?? ['web_search']);
  const closed = new Set(over.closed ?? ['gmail_search', 'gmail_inbox', 'gmail_unread', 'calendar_agenda', 'drive_search']);
  const box = makeToolbox({
    capability: { state: state(over.state), asked: '', resolve: (name) => (closed.has(name) ? null : tool(name)) },
    offered: () => offered,
    add: (tools) => tools.forEach((t) => { added.push(t.name); offered.add(t.name); }),
    asText: over.asText ?? false
  });
  return { box, added };
};

describe('open_toolbox', () => {
  it('opens the tool a need is about, said in plain words', async () => {
    const { box, added } = open();
    const out = await box.execute({ need: 'the weather in Oslo tomorrow' });
    expect(added).toContain('get_weather');
    expect(added.length).toBeLessThanOrEqual(TOOLBOX_OPENS);
    expect(out.content).toMatch(/^Opened: .*get_weather/);
    expect(out.failure).toBeUndefined();
  });

  it('opens an exact name, and says which were there already', async () => {
    const { box, added } = open({ offered: ['web_search', 'read_url'] });
    const out = await box.execute({ names: ['read_url', 'convert_currency'] });
    expect(added).toEqual(['convert_currency']);
    expect(out.content).toContain('Already on the table: read_url');
  });

  it('writes the arguments out for a model that reads its tools as text', async () => {
    const { box } = open({ asText: true });
    expect((await box.execute({ names: ['get_weather'] })).content).toContain('arguments: {"type":"object"');
  });

  it('never opens what the turn may not use: an account that is not linked gets its Connect step', async () => {
    const { box, added } = open();
    const out = await box.execute({ names: ['gmail_search'] });
    expect(added).toEqual([]);
    expect(out.failure).toBe('not_connected');
    expect(out.nextStep?.routes).toMatchObject([{ kind: 'connect', connectorId: 'gmail' }]);
  });

  it('on a turn that keeps accounts out it says so, and offers no button that would not help', async () => {
    const { box, added } = open({ state: { withheld: true, connectable: [], readsAccounts: false, linked: ['gmail'] } });
    const out = await box.execute({ names: ['gmail_search'] });
    expect(added).toEqual([]);
    expect(out.content).toContain('kept out of this reply');
    expect(out.nextStep).toBeUndefined();
  });

  it('a made-up name and an empty call open nothing', async () => {
    const { box, added } = open({ closed: ['teleport', 'not a list'] });
    expect((await box.execute({ names: ['teleport'] })).content).toContain('there is no tool with that name');
    expect((await box.execute({})).failure).toBe('input');
    expect((await box.execute({ names: 'not a list', need: 7 })).content).toBeTruthy();
    expect(added).toEqual([]);
  });

  it('finds the tools for a need in the person’s words', () => {
    expect(toolsForNeed('draw a fox', state())).toContain('offer_picture');
    expect(toolsForNeed('draw a fox', state({ picture: 'draw' }))[0]).toBe('generate_image');
    expect(toolsForNeed('price of NVDA stock', state())).toContain('get_stock');
    expect(toolsForNeed('convert 20 dollars to euros', state())).toContain('convert_currency');
  });
});

describe('the most tools a turn carries', () => {
  const many = Array.from({ length: MAX_TURN_TOOLS + 3 }, (_, i) => tool(`t${i}`));

  it('lets the last and never used go first, and keeps what was used', () => {
    const kept = withinTurnLimit(many, new Set([`t${MAX_TURN_TOOLS + 2}`, 't0'])).map((t) => t.name);
    expect(kept).toHaveLength(MAX_TURN_TOOLS);
    expect(kept).toContain(`t${MAX_TURN_TOOLS + 2}`);
    expect(kept).not.toContain(`t${MAX_TURN_TOOLS + 1}`);
  });

  it('leaves a list that fits alone', () => {
    const few = many.slice(0, 3);
    expect(withinTurnLimit(few, new Set())).toBe(few);
  });
});
