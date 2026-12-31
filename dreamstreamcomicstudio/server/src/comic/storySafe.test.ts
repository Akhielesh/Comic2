// @vitest-environment node
// The saved story is never changed by a question, nobody is taken out unasked, and the Director reads the chat as it is
// now (docs/features/live-agent.md § What a message changes). Invented stories, fakes only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDoc, emptyRender, pageSpecHash, type Card, type ComicDoc, type Msg } from '../../../shared/comic/doc.js';
import { applyOps } from '../../../shared/comic/ops.js';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import { writeAgainOf } from '../../../shared/comic/planAsk.js';
import { withPlanCounts } from '../../../shared/comic/settle.js';
import { DIRECTOR_SYSTEM_PROMPT, HISTORY_WINDOW, conversationForDirector, runDirectorTurn } from './director.js';
import { runAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type TestContext } from './orchestrator.fakes.js';
import { buildDirectorTools, createDirectorTurn, type DirectorTurn } from './tools.js';
import { writePagePlan } from './writer.js';

vi.mock('./writer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./writer.js')>();
  return { ...actual, writePagePlan: vi.fn(actual.writePagePlan) };
});

const toolCall = (id: string, name: string, args: unknown) => ({ id, name, arguments: JSON.stringify(args) });
/** A told story with a third person nobody drew yet. */
const story = (): ComicDoc => {
  const doc = plannedDoc();
  doc.brief = { ...doc.brief, setting: 'A spice market at dawn' };
  doc.cast = [...doc.cast, { id: 'c_bo', name: 'Bo', tier: 'support', look: { summary: 'A small dog' }, refs: [], sheet: emptyRender() }];
  return doc;
};
const scene = (userText: string, doc: ComicDoc = story(), init: Partial<DirectorTurn> = {}) => {
  const ctx = testContext(newSession(doc));
  const turn = createDirectorTurn({ userText, ...init });
  const tools = new Map(buildDirectorTools(ctx, turn).map((t) => [t.spec.function.name, t]));
  return { ctx, turn, call: async (name: string, args: Record<string, unknown>) => String(await tools.get(name)!.execute(args)) };
};
type Notice = Extract<Card, { type: 'notice' }>;
const names = (ctx: TestContext) => ctx.session.doc.cast.map((c) => c.name);

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.mocked(writePagePlan).mockReset();
  vi.restoreAllMocks();
});

describe('a question changes nothing', () => {
  it.each(['What is the story about?', 'Can you tell me more about Bo?', 'who is Maya and why does she run?', 'Tell me about the market'])('%s', async (said) => {
    const t = scene(said);
    const before = t.ctx.session.doc;
    expect(await t.call('update_brief', { premise: 'A dragon learns to bake.', setting: 'A castle' })).toMatch(/^Nothing changed\. The message only asks/);
    expect(await t.call('upsert_character', { name: 'Bo', look: { summary: 'A giant blue dog' } })).toMatch(/^Nothing changed/);
    expect(await t.call('upsert_character', { name: 'Zed', look: { summary: 'A robot' } })).toMatch(/^Nothing changed/);
    expect(await t.call('upsert_place', { name: 'Spice Market', look: 'A castle hall' })).toMatch(/^Nothing changed/);
    expect(await t.call('add_notes', { notes: ['They like Bo'] })).toMatch(/^Nothing noted/);
    expect(t.ctx.session.doc).toEqual(before);
    expect(t.turn.captured).toEqual([]);
  });

  it('fills what is still empty, and says what it left as it was', async () => {
    const doc = story();
    doc.brief = { ...doc.brief, audience: undefined, title: 'Untitled comic' };
    const t = scene('What would be a good title?', doc);
    const out = await t.call('update_brief', { title: 'The Dawn Recipe', audience: 'families', premise: 'Another story.' });
    expect(t.ctx.session.doc.brief).toMatchObject({ title: 'The Dawn Recipe', audience: 'families', premise: 'Maya must deliver a stolen recipe.' });
    expect(out).toContain('Left as saved: premise.');
  });

  it('a request in any words still goes through, and so does the model saying that it was one', async () => {
    const asked = scene('Can you make Bo a blue dog?');
    expect(await asked.call('upsert_character', { name: 'Bo', look: { summary: 'A blue dog' } })).toContain('BO');
    expect(asked.ctx.session.doc.cast.at(-1)!.look.summary).toBe('A blue dog');
    const told = scene('Bo is a blue dog, right?');
    await told.call('upsert_character', { name: 'Bo', look: { summary: 'A blue dog' }, change: true });
    expect(told.ctx.session.doc.cast.at(-1)!.look.summary).toBe('A blue dog');
    // The first message of a comic has nothing to protect.
    const first = scene('What about a fox who sells maps?', createEmptyDoc('p1'));
    await first.call('update_brief', { premise: 'A fox sells maps.' });
    expect(first.ctx.session.doc.brief.premise).toBe('A fox sells maps.');
  });
});

describe('a change is told', () => {
  it('names what was there and what is there now, and what may still be from the old story', async () => {
    const t = scene('Make it about a baker on the moon instead');
    const out = await t.call('update_brief', { premise: 'A baker opens a shop on the moon.', setting: 'The moon' });
    expect(out).toContain('premise "Maya must deliver a stolen recipe." → "A baker opens a shop on the moon."');
    expect(out).toContain('Still from before: the title "Spice Run"; places: SPICE MARKET; cast: MAYA, ARJUN, BO.');
    expect(out).toContain('take nobody out unless they said so');
    // The same words again are no change.
    expect(await t.call('update_brief', { setting: 'the moon' })).toBe('Nothing changed: the brief says that already.');
  });

  it('a place that became another place is asked for its new name', async () => {
    const t = scene('It should all happen in a lighthouse');
    expect(await t.call('upsert_place', { name: 'Spice Market', look: 'A lighthouse on a cliff, spiral stairs' })).toContain('call again with newName (the name of the new place)');
    // Nothing is saved until the name follows.
    expect(t.ctx.session.doc.places[0]).toMatchObject({ name: 'Spice Market', look: expect.not.stringContaining('lighthouse') });
    const out = await t.call('upsert_place', { name: 'Spice Market', newName: 'Cliff Lighthouse', look: 'A lighthouse on a cliff' });
    expect(out).toBe('Saved place CLIFF LIGHTHOUSE. Places: CLIFF LIGHTHOUSE.');
    expect(t.ctx.session.doc.pages[0].panels[0].placeId).toBe('pl_market');
    // More of the same place needs no other name.
    expect(await scene('add more lamps').call('upsert_place', { name: 'Spice Market', look: 'The spice market with more lamps' })).not.toContain('still called');
  });
});

describe('nobody is taken out unasked', () => {
  it('without clear words they stay, and one free button takes them out', async () => {
    const t = scene('Make the story shorter and calmer');
    const out = await t.call('remove_character', { name: 'Bo' });
    expect(out).toMatch(/^Not removed: the message doesn't say to take BO out/);
    await t.call('remove_character', { name: 'Arjun' });
    expect(names(t.ctx)).toEqual(['Maya', 'Arjun', 'Bo']);
    expect(t.turn.cards).toHaveLength(1);
    const card = t.turn.cards[0] as Notice;
    expect(card.text).toBe('Bo and Arjun are still in your comic.');
    expect(card.fixes).toEqual([{ label: 'Take Bo and Arjun out', free: true, action: { type: 'patch', ops: [{ op: 'character_remove', id: 'c_bo' }, { op: 'character_remove', id: 'c_arjun' }] } }]);
    await runAction(t.ctx, card.fixes![0].action, { confirmed: true, origin: 'user' });
    expect(names(t.ctx)).toEqual(['Maya']);
  });

  it.each(['Take Bo out of the story', 'remove the dog Bo please', 'I want it without Bo', "Bo shouldn't be in the comic"])('%s: out at once', async (said) => {
    const t = scene(said);
    expect(await t.call('remove_character', { name: 'Bo' })).toMatch(/^Removed BO\./);
    expect(names(t.ctx)).toEqual(['Maya', 'Arjun']);
    expect(t.turn.cards).toEqual([]);
    expect(t.turn.captured).toEqual(['removed Bo']);
  });

  it('somebody this very reply added can go again; places follow the same rule', async () => {
    const t = scene('Add a parrot');
    await t.call('upsert_character', { name: 'Pico', look: { summary: 'A parrot' } });
    expect(await t.call('remove_character', { name: 'Pico' })).toMatch(/^Removed PICO/);
    expect(await t.call('remove_place', { name: 'Spice Market' })).toMatch(/^Not removed/);
    expect(t.ctx.session.doc.places).toHaveLength(1);
  });

  it('somebody on a drawn page gets no free button: the page would need drawing again', async () => {
    let doc = story();
    doc.pages[0].panels[0].castIds = ['c_maya', 'c_bo'];
    doc = applyOps(doc, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', specHash: pageSpecHash(doc, doc.pages[0]), asset: { path: 'art/1.webp', source: 'generated', at: 1 } } }]);
    const t = scene('Make it calmer', doc);
    await t.call('remove_character', { name: 'Bo' });
    const card = t.turn.cards[0] as Notice;
    expect(card.fixes).toBeUndefined();
    expect(card.text).toBe('Bo is on a page that is already drawn, so nothing was taken out. To do it anyway, write "remove Bo".');
  });
});

describe('the length somebody says', () => {
  it('before pages exist it is theirs; a range stays a range for the plan', async () => {
    vi.stubEnv('COMIC_STORY_SHAPES', 'all');
    const blank = (): ComicDoc => ({ ...story(), pages: [], planStatus: 'none' });
    const exact = scene('make it 14 pages', blank());
    await exact.call('set_format', { pageCount: 14 });
    expect(exact.ctx.session.doc.format).toMatchObject({ pageCount: 14, pageCountBy: 'person' });
    const range = scene('about 15-20 pages', blank());
    await range.call('set_format', { pageCount: 18 });
    expect(range.ctx.session.doc.format.pageCount).toBe(18);
    expect(range.ctx.session.doc.format.pageCountBy).toBeUndefined();
    // The writer is told the room they gave.
    range.ctx.session.commit([{ op: 'message', msg: { id: 'u1', role: 'user', text: 'about 15-20 pages', at: 1 } }]);
    vi.mocked(writePagePlan).mockResolvedValue({ pages: plannedDoc().pages, newCast: [], model: 'w' });
    await range.call('plan_pages', {});
    expect(vi.mocked(writePagePlan).mock.calls[0][0]).toMatchObject({ pageRange: { min: 15, max: 20 } });
    vi.unstubAllEnvs();
  });
});

describe('what the Director reads of the chat', () => {
  const said = (role: Msg['role'], text: string, extra: Partial<Msg> = {}): Msg => ({ id: `m_${text.length}_${role}`, role, text, at: 1, ...extra });

  it("the start form's own lines are not read again as wishes", () => {
    const history = [said('user', 'A keeper loses the moon.\n\nFormat: 8-page manga, portrait, right to left.\nArt direction: soft ink.'), said('assistant', 'Lovely.'), said('user', 'Make it about 15 pages')];
    const [first, , last] = conversationForDirector(history, HISTORY_WINDOW, story());
    expect(first.content).toContain('A keeper loses the moon.');
    expect(first.content).not.toMatch(/8-page|manga|soft ink/);
    expect(first.content).toContain('the DOC SUMMARY has what holds now');
    expect(last.content).toBe('Make it about 15 pages');
    // Words that only look like a form line, inside a story, stay.
    const script = conversationForDirector([said('user', 'Look: she runs.\n\nThen the bridge falls.')], HISTORY_WINDOW, story());
    expect(script[0].content).toContain('she runs');
  });

  it('an earlier plan is described as it was, not with the pages the comic has now', () => {
    const doc = story();
    const twelve = { ...doc, pages: Array.from({ length: 12 }, (_, i) => ({ ...doc.pages[0], id: `p${i}`, n: i + 1 })) };
    const card = withPlanCounts({ type: 'breakdown', id: 'b1', view: 'plan', cover: true } as Extract<Card, { type: 'breakdown' }>, twelve);
    const read = JSON.stringify(conversationForDirector([said('user', 'plan it'), said('assistant', 'Here.', { cards: [card as Card] })], HISTORY_WINDOW, doc));
    expect(read).toContain('[showed the page breakdown: 12 pages, 36 panels; the comic has 3 now]');
  });

  it('its rules say that a question changes nothing and that written pages wait for their button', () => {
    expect(DIRECTOR_SYSTEM_PROMPT).toMatch(/1\. Capture first[^\n]*A question changes nothing; take nobody out unasked\./);
    const tools = buildDirectorTools(testContext(newSession(story())), createDirectorTurn({ userText: 'x' }));
    expect(tools.find((t) => t.spec.function.name === 'plan_pages')!.spec.function.description).toMatch(/Pages already written: this asks the user first, on one priced button\./);
  });
});

describe('the whole reply', () => {
  const turn = async (doc: ComicDoc, text: string, llm: ReturnType<typeof scriptedLlm>, extra: Parameters<typeof testContext>[1] = {}) => {
    const session = newSession(doc);
    await runDirectorTurn(testContext(session, { llm, ...extra }), { text, attachments: [] });
    return session.doc.conversation.at(-1)!;
  };

  it('a rewrite asked for in the chat ends on the one question, with nothing else to press', async () => {
    const reply = await turn(story(), 'write a new plan, scarier', scriptedLlm({ director: [{ toolCalls: [toolCall('p', 'plan_pages', { instructions: 'scarier' })] }, { text: '' }] }));
    expect(reply.text).toContain('Your pages are as they were.');
    expect(reply.text).not.toMatch(/\bDone\b/);
    expect(reply.cards!.filter((c) => writeAgainOf(c))).toHaveLength(1);
    expect(reply.cards!.some((c) => c.type === 'gate' || c.type === 'ideas')).toBe(false);
    expect(reply.suggestions ?? []).toEqual([]);
    expect(writePagePlan).not.toHaveBeenCalled();
  });

  it('says what writing cost, once, before a question it ends with, and never in dollars to somebody on a share', async () => {
    const revise = () => {
      vi.mocked(writePagePlan).mockImplementation(async ({ doc, llm, pageIds }) => {
        await llm.complete({ role: 'writer', messages: [{ role: 'user', content: 'x' }] });
        return { pages: doc.pages.filter((p) => pageIds!.includes(p.id)).map((p) => ({ ...p, summary: 'Calmer.' })), newCast: [], model: 'w' };
      });
      return scriptedLlm({
        director: [{ toolCalls: [toolCall('r', 'revise_pages', { pages: [2], instructions: 'calmer' })] }, { text: 'Page 2 is calmer now. Shall I do page 3 too?' }],
        writer: [{ text: '{}' }]
      });
    };
    const reply = await turn(story(), 'make page 2 calmer', revise());
    expect(reply.text).toMatch(/^Page 2 is calmer now\. Writing this cost (?:less than )?\$\d+\.\d\d\. Shall I do page 3 too\?$/);
    const governed = await turn(story(), 'make page 2 calmer', revise(), { caps: { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 60, exhausted: false, pctPerStandardPage: 2 } } });
    expect(governed.text).toMatch(/Writing this cost .*of your usage\./);
    expect(governed.text).not.toContain('$');
  });
});
