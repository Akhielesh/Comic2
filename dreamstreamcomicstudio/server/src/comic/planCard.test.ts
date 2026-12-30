// @vitest-environment node
// One approval (docs/features/comic-studio-v4.md § One approval): a finished plan comes back on one card with its price
// and one Approve. The first half is the money proof: whatever the confirm setting, nothing is drawn from a plan until
// somebody approves it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, Gate, Settings as ComicSettings } from '../../../shared/comic/doc.js';
import { readStageFacts } from '../../../shared/comic/stage.js';
import { planPlaced } from '../../../shared/comic/structure/edit.js';
import { inverseOps } from '../../../shared/comic/undo.js';
import { summarizeComicWork } from '../../../shared/comic/workspaceActivity.js';
import { runDirectorDraft } from './directorDraft.js';
import { planPages, refreshPlanCard, runAction } from './jobs.js';
import { fakeImages, newSession, plannedDoc, scriptedLlm, testContext, type TestContext } from './orchestrator.fakes.js';
import { buildDirectorTools, buildTurnToolset, createDirectorTurn, type DirectorTurn } from './tools.js';
import { toolGroups } from './tools/index.js';
import { editStructureTool } from './tools/structure.js';
import type { LlmRequest } from './types.js';

const rawPage = (n: number, panels = 3) => ({
  n, summary: `Maya runs through lane ${n}.`, layout: '', turnHook: 'Who follows her?',
  panels: Array.from({ length: panels }, (_, i) => ({ n: i + 1, size: 'medium', shot: i ? 'medium' : 'wide', angle: '', action: `Maya passes stall ${n}.${i + 1}.`, castIds: ['Maya'], placeId: 'Spice Market', mood: '', lines: [] }))
});
/** Writes the pages it was asked for (a whole plan, or the pages being rewritten). */
const writer = (total: number) =>
  scriptedLlm({
    writer: Array.from({ length: 6 }, () => (req: LlmRequest) => {
      const only = /Rewrite only pages? ([\d, ]+)/i.exec(req.messages.map((m) => String(m.content)).join('\n'));
      const ns = only ? (only[1].match(/\d+/g) ?? []).map(Number) : Array.from({ length: total }, (_, i) => i + 1);
      const json = { title: 'Spice Run', pages: ns.map((n) => rawPage(n)), newCast: [] };
      return { json, text: JSON.stringify(json) };
    })
  });

/** A story with a look and a cast and no plan yet. */
const story = (settings: Partial<ComicSettings> = {}): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = [];
  doc.planStatus = 'none';
  doc.format = { ...doc.format, pageCount: 3 };
  doc.settings = { ...doc.settings, ...settings };
  return doc;
};
const start = (doc: ComicDoc, extra: Parameters<typeof testContext>[1] = {}) => {
  const images = fakeImages();
  const ctx = testContext(newSession(doc), { llm: writer(doc.format.pageCount), images, ...extra });
  return { ctx, images };
};
const director = (ctx: TestContext, userText: string, turn: Partial<DirectorTurn> = {}) => {
  const state = createDirectorTurn({ userText, drawIntent: 'explicit', ...turn });
  const tools = new Map(buildDirectorTools(ctx, state).map((t) => [t.spec.function.name, t]));
  return { state, call: (name: string, args: Record<string, unknown> = {}) => tools.get(name)!.execute(args) };
};
const cardTypes = (ctx: TestContext) => ctx.session.doc.conversation.flatMap((m) => (m.cards ?? []).map((c) => c.type));

const SETTINGS: [string, Partial<ComicSettings>, Parameters<typeof testContext>[1]?][] = [
  ['always ask', { confirm: 'always' }],
  ['ask before big spends', { confirm: 'big', bigSpendUsd: 0.5 }],
  ['ask before big spends, far below the limit', { confirm: 'big', bigSpendUsd: 500 }],
  ['never ask', { confirm: 'never' }],
  ['never ask, with a budget the drawing would pass', { confirm: 'never', budgetUsd: 0.02 }]
];

describe('no plan is drawn without an Approve', () => {
  it.each(SETTINGS)('%s: planned from the button, the drawing waits on its card and starts from Approve alone', async (_name, settings) => {
    const { ctx, images } = start(story(settings));
    // The budget cannot be so small that the writer itself is refused: it is set once the plan is in.
    const cap = ctx.session.doc.settings.budgetUsd;
    if (cap) ctx.session.commit([{ op: 'settings', patch: { budgetUsd: undefined } }]);
    if (cap) {
      const plan = await planPages(ctx, {}, { skipReview: true });
      expect(plan.status).toBe('done');
      ctx.session.commit([{ op: 'settings', patch: { budgetUsd: cap } }]);
    }
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    await ctx.settled();
    const gate = ctx.session.doc.gate!;
    expect(gate).toMatchObject({ status: 'open', reason: cap ? 'budget' : 'plan_review', action: { type: 'render_pages', includeCover: true } });
    expect(gate.estimateUsd).toBeGreaterThan(0);
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.planStatus).toBe('draft');

    // Asking again, editing the plan, even locking the look: still nothing.
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    ctx.session.commit([{ op: 'style', patch: { status: 'locked' } }]);
    await ctx.settled();
    expect(images.calls).toHaveLength(0);

    await runAction(ctx, { type: 'approve_gate', gateId: ctx.session.doc.gate!.id }, { confirmed: true });
    await ctx.settled();
    expect(images.calls.length).toBeGreaterThan(0);
    expect(ctx.session.doc.planStatus).toBe('approved');
    expect(ctx.session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
  });

  it.each(SETTINGS.slice(0, 4))('%s: the Director told to plan and draw plans, and the draw waits', async (_name, settings) => {
    const { ctx, images } = start(story(settings));
    const turn = director(ctx, 'plan it and draw it');
    const planned = await turn.call('plan_pages');
    expect(planned).toContain('The plan card is in your reply');
    expect(await turn.call('render_pages')).toMatch(/^Refused: a spend from this turn is already waiting/);
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(turn.state).toMatchObject({ gated: true, outcome: 'gated' });

    // The next message asks for the drawing without approving: the same rule, on a fresh card.
    const next = director(ctx, 'draw the pages');
    await next.call('render_pages');
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.gate).toMatchObject({ status: 'open', reason: 'plan_review' });
  });

  it('"Not now" on the plan card draws nothing and keeps the plan', async () => {
    const { ctx, images } = start(story({ confirm: 'never' }));
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    await runAction(ctx, { type: 'decline_gate', gateId: ctx.session.doc.gate!.id }, { confirmed: true });
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.pages).toHaveLength(3);
    expect(ctx.session.doc.planStatus).toBe('draft');
  });

  it('pages rewritten in a turn are never drawn unseen in it, even on an approved plan that is never asked about', async () => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    const { ctx, images } = start(doc);
    const turn = director(ctx, 'rewrite page 2 and draw it');
    await turn.call('revise_pages', { pages: [2], instructions: 'quieter' });
    await turn.call('render_pages', { pages: [2] });
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.gate).toMatchObject({ status: 'open', reason: 'plan_review', action: { type: 'render_pages', pageIds: ['pg_2'] } });
  });
});

describe('the one plan card', () => {
  it('is one message: the plan, its price and Approve, and only free chips beside it', async () => {
    const { ctx } = start(story({ confirm: 'big' }));
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    // The pages beside their gate: the comic list and older clients read the pair, the studio shows it as one card.
    expect(cardTypes(ctx)).toEqual(['breakdown', 'gate']);
    expect(summarizeComicWork(ctx.session.doc).finished.map((f) => f.kind)).toContain('plan');
    const said = ctx.session.doc.conversation.at(-1)!;
    expect(said.text).toMatch(/3 pages/);
    // The price is on the card and its button, never said a second time in the words.
    expect(said.text).not.toMatch(/\$\d/);
    expect(ctx.session.doc.gate!.estimateUsd).toBeGreaterThan(0);
    expect((said.nextSteps ?? []).every((s) => !s.action || s.action.type === 'patch')).toBe(true);
  });

  it('a plan made again replaces its card: one is open, at the price of the new plan', async () => {
    const { ctx } = start(story());
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    const first = ctx.session.doc.gate!.id;
    ctx.session.commit([{ op: 'brief', patch: { premise: 'Maya must give the recipe back.' } }]);
    await runAction(ctx, { type: 'plan_pages', replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(ctx.session.doc.gate).toMatchObject({ status: 'open', reason: 'plan_review' });
    expect(ctx.session.doc.gate!.id).not.toBe(first);
  });

  it('never pushes aside another question that is waiting', async () => {
    const { ctx } = start(story());
    const looks: Gate = { id: 'gate_looks', reason: 'policy', model: 'm', title: 'Looks', summary: 'Draw 3 looks', estimateUsd: 0.1, imageCount: 3, action: { type: 'render_style_options', count: 3 }, status: 'open', createdAt: Date.now() };
    ctx.session.commit([{ op: 'gate', gate: looks }]);
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    expect(ctx.session.doc.gate).toMatchObject({ id: 'gate_looks', status: 'open' });
    expect(cardTypes(ctx)).toEqual(['breakdown']);
  });

  it('with no key to draw with, the plan still shows and says why nothing can be drawn', async () => {
    const { ctx, images } = start(story(), { keys: {} as never });
    await planPages(ctx, {});
    expect(ctx.session.doc.gate ?? null).toBeNull();
    expect(cardTypes(ctx)).toEqual(['breakdown', 'notice']);
    expect(images.calls).toHaveLength(0);
  });

  it('a draft of the whole comic ends on the same one card, titled before it is up', async () => {
    const doc = story();
    doc.brief = { ...doc.brief, title: '' };
    doc.directorDraft = { idea: 'A courier races through a spice market in 3 pages.', status: 'planning' };
    const { ctx, images } = start(doc);
    await runDirectorDraft(ctx, 'A courier races through a spice market in 3 pages.');
    expect(cardTypes(ctx).filter((t) => t === 'gate' || t === 'breakdown')).toEqual(['breakdown', 'gate']);
    expect(ctx.session.doc.brief.title).toBe('Spice Run');
    expect(ctx.session.doc.gate).toMatchObject({ status: 'open', reason: 'plan_review' });
    expect(images.calls).toHaveLength(0);
  });
});

describe('rewriting pages of an approved plan', () => {
  it('keeps the approval while the rewrite costs no more to draw', async () => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    const { ctx } = start(doc);
    await planPages(ctx, { pageIds: ['pg_2'], instructions: 'quieter' });
    expect(ctx.session.doc.planStatus).toBe('approved');
    expect(ctx.session.doc.gate ?? null).toBeNull();
  });
});

describe('the comic list still reads every planning stage (summary version 1, stage version 1)', () => {
  it('being planned, waiting for Approve and being drawn', async () => {
    const doc = story();
    doc.directorDraft = { idea: 'x', status: 'planning' } as ComicDoc['directorDraft'];
    const planning = summarizeComicWork(doc);
    const { ctx } = start(story());
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    const waiting = summarizeComicWork(ctx.session.doc);
    const drawing = structuredClone(ctx.session.doc);
    drawing.gate = null;
    drawing.planStatus = 'approved';
    drawing.pages[0].render = { ...drawing.pages[0].render, status: 'rendering' };
    const drawn = summarizeComicWork(drawing);
    expect(planning).toMatchObject({ v: 1, stage: { v: 1 } });
    expect(waiting).toMatchObject({ v: 1, attention: 'approval', working: false, stage: { v: 1, stage: 'plan' } });
    expect(drawn).toMatchObject({ v: 1, attention: null, working: true, stage: { v: 1 } });
    expect(readStageFacts(waiting.stage)).toEqual(waiting.stage);
  });
});

describe('the plan card follows the pages under it', () => {
  beforeEach(() => vi.stubEnv('COMIC_BOOK_LENGTH', 'all'));
  afterEach(() => vi.unstubAllEnvs());
  /** A planned comic whose card is open. */
  const offered = async (panels: number, pages = 3) => {
    const doc = story({ confirm: 'never' });
    doc.format = { ...doc.format, pageCount: pages };
    const { ctx, images } = start(doc, { llm: scriptedLlm({ writer: [() => { const json = { title: 'Spice Run', pages: Array.from({ length: pages }, (_, i) => rawPage(i + 1, panels)), newCast: [] }; return { json, text: JSON.stringify(json) }; }] }) });
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    await ctx.settled();
    return { ctx, images, was: ctx.session.doc.gate! };
  };
  const pinned = (gate: Gate | null | undefined) => (gate?.action as { pageIds?: string[] }).pageIds;
  const pageIds = (ctx: TestContext) => ctx.session.doc.pages.map((p) => p.id);
  const gateCards = (ctx: TestContext) => ctx.session.doc.conversation.flatMap((m) => m.cards ?? []).filter((c) => c.type === 'gate');
  /** The card in the turn's reply, its price and its Approve are all for the pages the comic has now. */
  const isForEveryPage = async (ctx: TestContext, images: ReturnType<typeof fakeImages>, was: Gate) => {
    const gate = ctx.session.doc.gate!;
    expect(gate.id).not.toBe(was.id);
    expect(gate).toMatchObject({ status: 'open', reason: 'plan_review', action: { type: 'render_pages', includeCover: true } });
    expect(pinned(gate)).toEqual(pageIds(ctx));
    expect(gate.estimateUsd).toBeGreaterThan(was.estimateUsd);
    expect(images.calls).toHaveLength(0);
    // The old card's Approve draws nothing.
    await expect(runAction(ctx, { type: 'approve_gate', gateId: was.id }, { confirmed: true })).rejects.toMatchObject({ status: 409 });
    await runAction(ctx, { type: 'approve_gate', gateId: gate.id }, { confirmed: true });
    await ctx.settled();
    expect(ctx.session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
    expect(ctx.session.doc.cover.render.status).toBe('ready');
  };

  it('another format that makes more pages is priced for all of them, in the same reply', async () => {
    const { ctx, images, was } = await offered(6, 4);
    const state = createDirectorTurn({ userText: 'make it a webtoon', attachments: [] });
    const reply = await buildTurnToolset(ctx, state, toolGroups()).tools.find((t) => t.spec.function.name === 'reshape_book')!.execute({ kind: 'webtoon' });
    expect(ctx.session.doc.pages.length).toBeGreaterThan(4);
    expect(reply).toContain('priced again');
    expect(state).toMatchObject({ gated: true, outcome: 'gated' });
    expect(state.cards.filter((c) => c.type === 'gate')).toEqual([expect.objectContaining({ gateId: ctx.session.doc.gate!.id })]);
    await isForEveryPage(ctx, images, was);
  });

  it('a page split by the Director is priced with the rest', async () => {
    const { ctx, images, was } = await offered(4);
    const state = createDirectorTurn({ userText: 'split page 2 at panel 3', attachments: [] });
    expect(await editStructureTool(ctx, state).execute({ edits: [{ do: 'split_page', page: 2, panel: 3 }] })).toContain('The plan card is in your reply');
    expect(ctx.session.doc.pages).toHaveLength(4);
    expect(state.cards.map((c) => c.type)).toEqual(expect.arrayContaining(['structure_change', 'gate']));
    await isForEveryPage(ctx, images, was);
  });

  it('a change inside a page keeps the card that is up', async () => {
    const { ctx, was } = await offered(4);
    const [a, b] = ctx.session.doc.pages[1].panels.map((p) => p.id);
    await editStructureTool(ctx, createDirectorTurn({ userText: 'swap panels 1 and 2 on page 2', attachments: [] })).execute({ edits: [{ do: 'swap_panels', page: 2, panels: [1, 2] }] });
    expect(ctx.session.doc.pages[1].panels.slice(0, 2).map((p) => p.id)).toEqual([b, a]);
    expect(ctx.session.doc.gate).toEqual(was);
  });

  it('pages split and put back by hand change the card where it is; once the chat went on it comes again below', async () => {
    const { ctx, images, was } = await offered(4);
    const split = async () => {
      const before = ctx.session.doc;
      const plan = planPlaced(before, [{ do: 'split_page', pageId: before.pages[1].id, panelId: before.pages[1].panels[2].id }], { composed: false, now: 1, newId: (p) => `${p}_${before.rev}` });
      if (plan.ok === false) throw new Error(plan.reason);
      await runAction(ctx, { type: 'patch', ops: plan.ops }, { confirmed: false, origin: 'user' });
      await refreshPlanCard(ctx, before);
      return inverseOps(before, plan.ops);
    };
    const messages = ctx.session.doc.conversation.length;
    const undo = await split();
    expect(ctx.session.doc.conversation).toHaveLength(messages);
    expect(pinned(ctx.session.doc.gate)).toEqual(pageIds(ctx));
    expect(gateCards(ctx)).toEqual([expect.objectContaining({ gateId: ctx.session.doc.gate!.id })]);
    expect(ctx.session.doc.conversation.at(-1)!.cards!.filter((c) => c.type === 'breakdown')).toHaveLength(1);

    const before = ctx.session.doc;
    await runAction(ctx, { type: 'patch', ops: undo }, { confirmed: false, origin: 'user' });
    await refreshPlanCard(ctx, before);
    expect(ctx.session.doc.pages).toHaveLength(3);
    expect(ctx.session.doc.gate!.estimateUsd).toBeCloseTo(was.estimateUsd, 4);
    expect(pinned(ctx.session.doc.gate)).toEqual(pageIds(ctx));

    ctx.session.commit([{ op: 'message', msg: { id: 'm_later', role: 'user', text: 'nice', at: 5 } }]);
    await split();
    const last = ctx.session.doc.conversation.at(-1)!;
    expect(last).toMatchObject({ role: 'assistant', text: 'Your comic has 4 pages now, so here is its new card to approve.' });
    expect(gateCards(ctx)[0]).toMatchObject({ closed: { status: 'replaced' } });
    await isForEveryPage(ctx, images, was);
  });

  it('one page somebody asked for stays that page', async () => {
    const { ctx } = await offered(4);
    await runAction(ctx, { type: 'render_pages', pageIds: [ctx.session.doc.pages[0].id] }, { confirmed: false, forceGate: 'plan_review' });
    const asked = ctx.session.doc.gate!;
    expect(pinned(asked)).toHaveLength(1);
    const before = ctx.session.doc;
    ctx.session.commit([{ op: 'page_delete', id: before.pages[2].id, deletedAt: 1 }]);
    await refreshPlanCard(ctx, before);
    expect(ctx.session.doc.gate).toEqual(asked);
  });
});
