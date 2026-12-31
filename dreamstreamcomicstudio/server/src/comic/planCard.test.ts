// @vitest-environment node
// One approval (docs/features/simple-creation.md § One offer): written pages come back with the comic's Book card, its
// price and one Approve. The first half is the money proof: whatever the confirm setting, nothing is drawn from a plan
// until somebody approves it. The last part is the plan card older comics have (a gate for every page), which still follows
// its pages and still approves.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicDoc, Gate, Settings as ComicSettings, WorkPlan, WorkPlanCard } from '../../../shared/comic/doc.js';
import { planTotalUsd } from '../../../shared/comic/workPlan.js';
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
import { offerForReply, refreshOfferedBook } from './workPlan.js';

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
/** The end of a Director turn: the reply takes the card the turn asked for (director.ts does this with its message). */
const endTurn = async (ctx: TestContext, before: ComicDoc, state: DirectorTurn) => {
  const out = await offerForReply(ctx, { before, cards: state.cards, planned: state.plannedThisTurn, wanted: !!state.bookAsked });
  ctx.session.commit([...out.ops, { op: 'message', msg: { id: `m_reply_${ctx.session.doc.rev}`, role: 'assistant', text: 'Here it is.', at: 9, cards: [...state.cards, ...out.cards] } }], { origin: 'director' });
  return out;
};
/** Approve on the Book card that is up, as the person's tap sends it. */
const approveBook = async (ctx: TestContext, plan: WorkPlan = ctx.session.doc.workPlan!) => {
  const out = await runAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps) }, { confirmed: true, origin: 'user' });
  await ctx.settled();
  return out;
};
const bookCards = (ctx: TestContext) => ctx.session.doc.conversation.flatMap((m) => m.cards ?? []).filter((c): c is WorkPlanCard => c.type === 'work_plan');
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
    const plan = ctx.session.doc.workPlan!;
    expect(plan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(plan.steps.map((p) => p.kind)).toEqual(['sheets', 'pages', 'cover']);
    expect(planTotalUsd(plan.steps)).toBeGreaterThan(0);
    // One price: no gate card beside it.
    expect(ctx.session.doc.gate ?? null).toBeNull();
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.planStatus).toBe('draft');

    // Asking again, editing the plan, even locking the look: still nothing.
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    ctx.session.commit([{ op: 'style', patch: { status: 'locked' } }]);
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(bookCards(ctx).filter((c) => !c.closed)).toHaveLength(1);

    if (cap) {
      // Over the budget the person set: Approve starts nothing and leaves the card up, until they raise it.
      await approveBook(ctx);
      expect(images.calls).toHaveLength(0);
      expect(ctx.session.doc.workPlan).toMatchObject({ status: 'proposed' });
      ctx.session.commit([{ op: 'settings', patch: { budgetUsd: 50 } }]);
    }
    await approveBook(ctx);
    expect(images.calls.length).toBeGreaterThan(0);
    expect(ctx.session.doc.planStatus).toBe('approved');
    expect(ctx.session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
  });

  it.each(SETTINGS.slice(0, 4))('%s: the Director told to plan and draw plans, and the draw waits', async (_name, settings) => {
    const { ctx, images } = start(story(settings));
    const before = ctx.session.doc;
    const turn = director(ctx, 'plan it and draw it');
    await turn.call('plan_pages');
    // The pages, their characters and the cover: nothing starts before the card this reply brings.
    expect(await turn.call('render_character_sheets')).toMatch(/^The Book card comes with your reply/);
    expect(await turn.call('render_pages')).toMatch(/^Refused: a spend from this turn is already waiting/);
    expect(turn.state).toMatchObject({ gated: true, outcome: 'gated' });
    const first = await endTurn(ctx, before, turn.state);
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(first).toMatchObject({ state: 'offered', cards: [{ type: 'work_plan', kind: 'book' }] });

    // The next message asks for the drawing without approving: the same rule, on a card that follows it down.
    const then = ctx.session.doc;
    const next = director(ctx, 'draw the pages');
    expect(await next.call('render_pages')).toMatch(/^The Book card comes with your reply/);
    const again = await endTurn(ctx, then, next.state);
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(again.state).toBe('moved');
    expect(ctx.session.doc.workPlan).toMatchObject({ status: 'proposed' });
    expect(ctx.session.doc.gate ?? null).toBeNull();
  });

  it('"Not now" on the card draws nothing and keeps the plan', async () => {
    const { ctx, images } = start(story({ confirm: 'never' }));
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    await runAction(ctx, { type: 'decline_work_plan', planId: ctx.session.doc.workPlan!.id }, { confirmed: true });
    await ctx.settled();
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.workPlan?.status).toBe('declined');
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

describe('the pages come with the one card', () => {
  it('is one message: the pages and the Book card, the price on the card alone, and beside it only free chips and page 1 in four looks, which says its price', async () => {
    const { ctx } = start(story({ confirm: 'big' }));
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    expect(cardTypes(ctx)).toEqual(['breakdown', 'work_plan']);
    expect(summarizeComicWork(ctx.session.doc).finished.map((f) => f.kind)).toContain('plan');
    const said = ctx.session.doc.conversation.at(-1)!;
    expect(said.text).toMatch(/3 pages/);
    // The price is on the card and its button, never said a second time in the words (what the writing cost is, once).
    expect(said.text.replace(/ Writing this cost [^.]*\.\d\d\./, '')).not.toMatch(/\$\d/);
    const paid = (said.nextSteps ?? []).filter((s) => s.action && s.action.type !== 'patch');
    expect(paid.map((s) => s.label)).toEqual(['See page 1 in 4 looks']);
    expect(paid[0].usd).toBeGreaterThan(0);
  });

  it('a plan made again replaces its card: one is open, at the price of the new plan', async () => {
    const { ctx } = start(story());
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    const first = ctx.session.doc.workPlan!.id;
    ctx.session.commit([{ op: 'brief', patch: { premise: 'Maya must give the recipe back.' } }]);
    await runAction(ctx, { type: 'plan_pages', replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(ctx.session.doc.workPlan).toMatchObject({ status: 'proposed', kind: 'book' });
    expect(ctx.session.doc.workPlan!.id).not.toBe(first);
    expect(bookCards(ctx).map((c) => c.closed ?? 'open')).toEqual(['replaced', 'open']);
  });

  it('never pushes aside another question that is waiting: the book waits for its answer', async () => {
    const { ctx, images } = start(story());
    const looks: Gate = { id: 'gate_looks', reason: 'policy', model: 'm', title: 'Looks', summary: 'Draw 3 looks', estimateUsd: 0.1, imageCount: 3, action: { type: 'render_style_options', count: 3 }, status: 'open', createdAt: Date.now() };
    ctx.session.commit([{ op: 'gate', gate: looks }]);
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    expect(ctx.session.doc.gate).toMatchObject({ id: 'gate_looks', status: 'open' });
    expect(cardTypes(ctx)).toEqual(['breakdown', 'work_plan']);
    await approveBook(ctx);
    expect(images.calls).toHaveLength(0);
    expect(ctx.session.doc.workPlan?.status).toBe('proposed');
    expect(ctx.session.doc.gate).toMatchObject({ id: 'gate_looks', status: 'open' });
  });

  it('with no key to draw with, the plan still shows and says why nothing can be drawn', async () => {
    const { ctx, images } = start(story(), { keys: {} as never });
    await planPages(ctx, {});
    expect(ctx.session.doc.gate ?? null).toBeNull();
    expect(ctx.session.doc.workPlan ?? null).toBeNull();
    expect(cardTypes(ctx)).toEqual(['breakdown', 'notice']);
    expect(images.calls).toHaveLength(0);
  });

  it('a draft of the whole comic ends on the same one card, titled before it is up', async () => {
    const doc = story();
    doc.brief = { ...doc.brief, title: '' };
    doc.directorDraft = { idea: 'A courier races through a spice market in 3 pages.', status: 'planning' };
    const { ctx, images } = start(doc);
    await runDirectorDraft(ctx, 'A courier races through a spice market in 3 pages.');
    expect(cardTypes(ctx).filter((t) => t === 'gate' || t === 'breakdown' || t === 'work_plan')).toEqual(['breakdown', 'work_plan']);
    expect(ctx.session.doc.brief.title).toBe('Spice Run');
    expect(ctx.session.doc.workPlan).toMatchObject({ status: 'proposed', kind: 'book' });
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
    drawing.workPlan = { ...drawing.workPlan!, status: 'running' };
    drawing.planStatus = 'approved';
    drawing.pages[0].render = { ...drawing.pages[0].render, status: 'rendering' };
    const drawn = summarizeComicWork(drawing);
    expect(planning).toMatchObject({ v: 1, stage: { v: 1 } });
    expect(waiting).toMatchObject({ v: 1, attention: 'approval', working: false, stage: { v: 1, stage: 'plan' } });
    expect(drawn).toMatchObject({ v: 1, attention: null, working: true, stage: { v: 1 } });
    expect(readStageFacts(waiting.stage)).toEqual(waiting.stage);
  });
});

describe('the Book card follows the pages under it', () => {
  beforeEach(() => vi.stubEnv('COMIC_BOOK_LENGTH', 'all'));
  afterEach(() => vi.unstubAllEnvs());
  /** A planned comic whose Book card is open, on the message that shows the pages. */
  const offered = async (panels: number, pages = 3) => {
    const doc = story({ confirm: 'never' });
    doc.format = { ...doc.format, pageCount: pages };
    const { ctx, images } = start(doc, { llm: scriptedLlm({ writer: [() => { const json = { title: 'Spice Run', pages: Array.from({ length: pages }, (_, i) => rawPage(i + 1, panels)), newCast: [] }; return { json, text: JSON.stringify(json) }; }] }) });
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    return { ctx, images, was: ctx.session.doc.workPlan! };
  };
  const pagesRow = (ctx: TestContext) => ctx.session.doc.workPlan!.steps.find((s) => s.kind === 'pages')!;
  const drawsEveryPage = async (ctx: TestContext, images: ReturnType<typeof fakeImages>) => {
    expect(pagesRow(ctx).count).toBe(ctx.session.doc.pages.length);
    expect(images.calls).toHaveLength(0);
    await approveBook(ctx);
    expect(ctx.session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
    expect(ctx.session.doc.cover.render.status).toBe('ready');
  };

  it('another format that makes more pages: the card in the same reply is for all of them, and the old Approve draws nothing', async () => {
    const { ctx, images, was } = await offered(6, 4);
    const before = ctx.session.doc;
    const state = createDirectorTurn({ userText: 'make it a webtoon', attachments: [] });
    const reply = await buildTurnToolset(ctx, state, toolGroups()).tools.find((t) => t.spec.function.name === 'reshape_book')!.execute({ kind: 'webtoon' });
    expect(ctx.session.doc.pages.length).toBeGreaterThan(4);
    expect(reply).toContain('The Book card comes with your reply');
    expect((await endTurn(ctx, before, state)).state).toBe('moved');
    expect(ctx.session.doc.workPlan!.id).not.toBe(was.id);
    expect(ctx.session.doc.workPlan!.was).toMatchObject({ reason: 'pages', n: ctx.session.doc.pages.length });
    expect(planTotalUsd(ctx.session.doc.workPlan!.steps)).toBeGreaterThan(planTotalUsd(was.steps));
    await approveBook(ctx, was);
    expect(images.calls).toHaveLength(0);
    await drawsEveryPage(ctx, images);
  });

  it('a page split by the Director is priced with the rest, in its reply', async () => {
    const { ctx, images } = await offered(4);
    const before = ctx.session.doc;
    const state = createDirectorTurn({ userText: 'split page 2 at panel 3', attachments: [] });
    expect(await editStructureTool(ctx, state).execute({ edits: [{ do: 'split_page', page: 2, panel: 3 }] })).toContain('The Book card comes with your reply');
    expect(ctx.session.doc.pages).toHaveLength(4);
    expect((await endTurn(ctx, before, state)).state).toBe('moved');
    expect(ctx.session.doc.conversation.at(-1)!.cards!.map((c) => c.type)).toEqual(['structure_change', 'work_plan']);
    await drawsEveryPage(ctx, images);
  });

  it('pages split and put back by hand price the card again where it is, also once the chat went on', async () => {
    const { ctx, images, was } = await offered(4);
    ctx.session.commit([{ op: 'message', msg: { id: 'm_later', role: 'user', text: 'nice', at: 5 } }]);
    const messages = ctx.session.doc.conversation.length;
    const before = ctx.session.doc;
    const plan = planPlaced(before, [{ do: 'split_page', pageId: before.pages[1].id, panelId: before.pages[1].panels[2].id }], { composed: false, now: 1, newId: (p) => `${p}_${before.rev}` });
    if (plan.ok === false) throw new Error(plan.reason);
    await runAction(ctx, { type: 'patch', ops: plan.ops }, { confirmed: false, origin: 'user' });
    expect(await refreshOfferedBook(ctx)).toMatchObject({ changed: true, closed: false });
    expect(ctx.session.doc.workPlan!.id).toBe(was.id);
    expect(pagesRow(ctx)).toMatchObject({ count: 4, label: 'Draw 4 pages' });

    await runAction(ctx, { type: 'patch', ops: inverseOps(before, plan.ops) }, { confirmed: false, origin: 'user' });
    await refreshOfferedBook(ctx);
    expect(ctx.session.doc.pages).toHaveLength(3);
    expect(planTotalUsd(ctx.session.doc.workPlan!.steps)).toBeCloseTo(planTotalUsd(was.steps), 4);
    expect(ctx.session.doc.conversation).toHaveLength(messages);
    await drawsEveryPage(ctx, images);
  });
});

describe('an older comic’s plan card follows the pages under it', () => {
  beforeEach(() => vi.stubEnv('COMIC_BOOK_LENGTH', 'all'));
  afterEach(() => vi.unstubAllEnvs());
  /** A planned comic whose card is open, as it was stored before the Book card: the pages and one gate for all of them. */
  const offered = async (panels: number, pages = 3) => {
    const doc = story({ confirm: 'never' });
    doc.format = { ...doc.format, pageCount: pages };
    const { ctx, images } = start(doc, { llm: scriptedLlm({ writer: [() => { const json = { title: 'Spice Run', pages: Array.from({ length: pages }, (_, i) => rawPage(i + 1, panels)), newCast: [] }; return { json, text: JSON.stringify(json) }; }] }) });
    await planPages(ctx, {}, { skipReview: true });
    await runAction(ctx, { type: 'render_pages', includeCover: true }, { confirmed: false, forceGate: 'plan_review' });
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
