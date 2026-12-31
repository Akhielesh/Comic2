// Plan of work, the server run (docs/features/live-agent.md § Plan of work): one Approve, then every step runs off the
// previous one's completion; the stops post a fresh card (grew, price, credit, checkpoint) or pause (stopped, budget,
// failed), and a paused plan's card carries Resume and End plan. Synthetic docs and fakes only: no network, no paid call.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { emptyRender, isPageStale, type Card, type ComicDoc, type Line, type Page, type SpendEntry, type WorkPlan, type WorkPlanCard } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { coverOutOfDate } from '../../../shared/comic/pictureFreshness.js';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { premiereDue } from '../../../shared/comic/finish.js';
import { planMaxUsd, planTotalUsd, remainingSteps } from '../../../shared/comic/workPlan.js';
import { startAction, withPictureMarks, type RunActionOptions } from './jobs.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { WORK_PLAN_RESTART_TEXT, recoveryOps } from './session.js';
import { buildDirectorTools, createDirectorTurn, planCarries, workPlanOffered } from './tools.js';
import { declineWorkPlan, findWorkPlanCard, offerForReply, proposeWorkPlan, refreshOfferedBook, rowSpendOf } from './workPlan.js';

const GOVERNED = (pctLeft: number): StudioCaps => ({ ...DEFAULT_CAPS, usage: { governed: true, pctLeft, exhausted: false, pctPerStandardPage: 1 } });
const USER: RunActionOptions = { confirmed: true, origin: 'user' };

const cardsOf = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []);
const planCards = (doc: ComicDoc) => cardsOf(doc).filter((c): c is WorkPlanCard => c.type === 'work_plan');
const kinds = (plan: Pick<WorkPlan, 'steps'> | undefined) => (plan?.steps || []).map((s) => s.kind);
const READY = () => ({ ...emptyRender(), status: 'ready' as const, asset: { path: 'drawn.webp', source: 'generated' as const, at: 1 } });

/** The doc with its cast sheets (and pages, and cover) drawn some other way meanwhile, the plan and its card kept. */
const drawnSince = (doc: ComicDoc, what: { pages?: boolean; cover?: boolean }): ComicDoc => {
  const next = structuredClone(doc);
  next.cast.forEach((c) => (c.sheet = READY()));
  if (what.pages) next.pages.forEach((p) => (p.render = READY()));
  if (what.cover) next.cover = { ...next.cover, render: READY() };
  return next;
};

/** A page whose third-width pov panel carries more words than it can hold (the plan-fit check holds it back). */
const overfullPage = (n: number): Page => {
  const words = 'listen the carrier behind those flower stalls has no plates and nobody has unloaded anything since morning which means someone wants us watching it closely tonight'.split(' ');
  const say = (id: string, count: number, seed: number): Line => ({ id, kind: 'speech', speakerId: 'c_arjun', text: Array.from({ length: count }, (_, i) => words[(seed + i) % words.length]).join(' ') });
  const panel = (k: number, over: Partial<Page['panels'][number]> = {}) => ({ id: `pn_${n}_${k}`, n: k, size: 'medium' as const, shot: 'medium' as const, action: `Beat ${k}.`, castIds: ['c_arjun'], lines: [] as Line[], ...over });
  return {
    id: `pg_${n}`,
    n,
    summary: `Page ${n} beat`,
    layout: 'Row 1: two equal panels. Row 2: one wide panel. Row 3: three small panels.',
    panels: [
      panel(1, { shot: 'wide', lines: [say('a', 10, 0)] }),
      panel(2),
      panel(3, { size: 'wide', shot: 'wide' }),
      panel(4, { size: 'small', shot: 'insert' }),
      panel(5, { size: 'small', shot: 'close_up', lines: [say('b', 17, 3)] }),
      panel(6, { size: 'small', shot: 'pov', lines: [say('c', 15, 5), say('d', 14, 9)] })
    ],
    render: emptyRender(),
    balloons: []
  };
};

/** Offer the planned comic's plan of work (a card in the conversation, as a card action would post it). */
async function offered(ctx: TestContext, kind: 'run' | 'book' = 'run'): Promise<WorkPlan> {
  const out = await proposeWorkPlan(ctx, kind, { origin: 'job' });
  if (!out.ok) throw new Error(out.reason);
  return out.plan;
}

/** Press Approve on the card (the route's path: startAction → the registered handler), and wait for the whole run. */
async function approve(ctx: TestContext, plan: WorkPlan, extra: { checkpoints?: string[]; quotedUsd?: number } = {}, opts: RunActionOptions = USER) {
  const started = await startAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: extra.quotedUsd ?? planTotalUsd(plan.steps), ...(extra.checkpoints ? { checkpoints: extra.checkpoints } : {}) }, opts);
  await started.done;
  await ctx.settled();
  return started.outcome;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('offer', () => {
  it('prices the comic’s own steps in order on one work_plan card; nothing is spent', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    expect(kinds(plan)).toEqual(['sheets', 'pages', 'cover', 'ready']);
    expect(plan.status).toBe('proposed');
    expect(plan.steps.map((s) => s.status)).toEqual(['todo', 'todo', 'todo', 'todo']);
    expect(plan.steps.slice(0, 3).every((s) => s.usd > 0)).toBe(true);
    expect(plan.steps[3].usd).toBe(0);
    expect(plan.steps.map((s) => s.label)).toEqual(['Character pictures (2)', 'Draw 3 pages', 'Cover', 'Ready to publish']);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'proposed' });
    const cards = planCards(session.doc);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ planId: plan.id, kind: 'run' });
    expect(cards[0].closed).toBeUndefined();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.spend.entries).toHaveLength(0);
  });

  it('the pages row leaves out the sheets the sheets row draws first', async () => {
    const ctx = testContext(newSession(plannedDoc()));
    const plan = await offered(ctx);
    const drawn = plannedDoc();
    drawn.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 } }));
    const alone = await proposeWorkPlan(testContext(newSession(drawn)), 'run', { origin: 'job' });
    expect(alone.ok).toBe(true);
    expect(kinds(alone.plan)).toEqual(['pages', 'cover', 'ready']);
    expect(plan.steps[1].usd).toBeCloseTo(alone.plan!.steps[0].usd, 4);
  });

  it('refuses a handmade book and a plan that is already running; two steps left is a plan', async () => {
    const handmade = plannedDoc();
    handmade.handmade = goldenBook();
    const hm = await proposeWorkPlan(testContext(newSession(handmade)), 'run');
    expect(hm.ok).toBe(false);

    const oneLeft = plannedDoc();
    oneLeft.cast.forEach((c) => (c.sheet = { ...emptyRender(), status: 'ready', asset: { path: `${c.id}.webp`, source: 'generated', at: 1 } }));
    oneLeft.settings = { ...oneLeft.settings };
    const session = newSession(oneLeft);
    const ctx = testContext(session);
    // Pages and cover are two steps: offered. A comic with only its cover left is one step: start it directly.
    expect((await proposeWorkPlan(ctx, 'run')).ok).toBe(true);
    expect(workPlanOffered(session.doc)).toBe(true);

    const running = await offered(testContext(newSession(plannedDoc())));
    const runSession = newSession({ ...plannedDoc(), workPlan: { ...running, status: 'running' } });
    const again = await proposeWorkPlan(testContext(runSession), 'run');
    expect(again).toMatchObject({ ok: false, reason: expect.stringMatching(/already running/) });
    expect(workPlanOffered(runSession.doc)).toBe(false);
  });

  it('a second offer replaces the first: the old card reads "replaced", and Approve on it starts nothing', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const first = await offered(ctx);
    const second = await offered(ctx);
    expect(session.doc.workPlan?.id).toBe(second.id);
    expect(findWorkPlanCard(session.doc, first.id)?.card.closed).toBe('replaced');
    expect(findWorkPlanCard(session.doc, second.id)?.card.closed).toBeUndefined();
    const outcome = await approve(ctx, first);
    expect(outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ id: second.id, status: 'proposed' });
  });

  it('a governed person’s card carries a share left, never dollars', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { caps: GOVERNED(80) });
    const plan = await offered(ctx);
    expect(plan.left).toEqual({ pct: expect.any(Number) });
    expect(plan.left).not.toHaveProperty('usd');
    expect(session.doc.conversation.at(-1)?.text ?? '').not.toMatch(/\$/);
  });
});

describe('the director’s propose_work_plan tool', () => {
  it('is free, says the card comes with the reply, gates the turn and posts nothing itself; never offered while a plan runs', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const turn = createDirectorTurn({ userText: 'make the whole comic', drawIntent: 'explicit' });
    const tool = buildDirectorTools(ctx, turn).find((t) => t.spec.function.name === 'propose_work_plan');
    expect(tool?.cost).toBe('free');
    const out = await tool!.execute({});
    expect(out).toMatch(/Book card/);
    expect(out).not.toMatch(/\$|≈/);
    expect(turn).toMatchObject({ gated: true, bookAsked: true });
    // The end of the turn commits the plan together with the reply that carries its card (offerForReply).
    expect(turn.cards.filter((c) => c.type === 'work_plan')).toHaveLength(0);
    expect(session.doc.workPlan).toBeUndefined();
    const reply = await offerForReply(ctx, { before: session.doc, cards: turn.cards, wanted: true });
    expect(reply).toMatchObject({ state: 'offered', cards: [{ type: 'work_plan', kind: 'book' }] });
    session.commit(reply.ops, { origin: 'director' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    // A second call in the same turn is refused (one approval per turn).
    expect(await tool!.execute({})).toMatch(/^Refused/);

    const running = newSession({ ...plannedDoc(), workPlan: { ...session.doc.workPlan!, status: 'running' } });
    const names = buildDirectorTools(testContext(running), createDirectorTurn({ userText: 'draw everything', drawIntent: 'explicit' })).map((t) => t.spec.function.name);
    expect(names).not.toContain('propose_work_plan');
  });

  it('while a plan runs, its own steps are refused to the director (never beyond the approved plan)', async () => {
    const plan = await offered(testContext(newSession(plannedDoc())));
    const doc = { ...plannedDoc(), workPlan: { ...plan, status: 'running' as const } };
    expect(planCarries(doc, { type: 'render_pages' })).toMatch(/^Refused: the plan of work/);
    expect(planCarries(doc, { type: 'render_sheets' })).toMatch(/^Refused/);
    expect(planCarries(doc, { type: 'render_cover' })).toMatch(/^Refused/);
    // A single named page or character is the person's own direct ask: not the plan's.
    expect(planCarries(doc, { type: 'render_pages', pageIds: ['pg_2'] })).toBeNull();
    expect(planCarries(doc, { type: 'render_sheets', characterIds: ['c_maya'] })).toBeNull();
    expect(planCarries({ ...doc, workPlan: { ...plan, status: 'paused' } }, { type: 'render_pages' })).toBeNull();

    const session = newSession(doc);
    const ctx = testContext(session);
    const tools = new Map(buildDirectorTools(ctx, createDirectorTurn({ userText: 'draw it', drawIntent: 'explicit' })).map((t) => [t.spec.function.name, t]));
    expect(await tools.get('render_pages')!.execute({})).toMatch(/^Refused: the plan of work/);
    expect(await tools.get('plan_pages')!.execute({})).toMatch(/plan of work/i);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});

describe('approve: one Approve runs every step', () => {
  it('runs sheets, pages, cover and ready one after another; the card reads done; spend is recorded per row', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const runAt = Date.now() - 5;
    const outcome = await approve(ctx, plan, {}, { ...USER, runAt });
    expect(outcome.status).toBe('done');
    const after = session.doc;
    expect(after.workPlan).toMatchObject({ id: plan.id, status: 'done', approvedAt: runAt, approvedUsd: planMaxUsd(plan.steps) });
    expect(after.workPlan!.ceiling).toBeGreaterThan(after.workPlan!.approvedUsd!);
    expect(after.workPlan!.steps.every((s) => s.status === 'done')).toBe(true);
    // 2 sheets, 3 pages, 1 cover: each drawn once, in the plan's order.
    const prompts = ctx.imagesFake.calls.map((c) => c.prompt);
    expect(prompts).toHaveLength(6);
    expect(prompts.slice(0, 2).every((p) => p.includes('Character model sheet'))).toBe(true);
    expect(after.cast.every((c) => c.sheet.status === 'ready')).toBe(true);
    expect(after.pages.every((p) => p.render.status === 'ready')).toBe(true);
    expect(after.cover.render.status).toBe('ready');
    const spent = Object.fromEntries(after.workPlan!.steps.map((s) => [s.kind, s.spentUsd ?? 0]));
    expect(spent.sheets).toBeGreaterThan(0);
    expect(spent.pages).toBeGreaterThan(0);
    expect(spent.cover).toBeGreaterThan(0);
    expect(spent.ready).toBe(0);
    expect(spent.sheets + spent.pages + spent.cover).toBeCloseTo(after.spend.totalUsd, 4);
    expect(after.spend.totalUsd).toBeLessThanOrEqual(after.workPlan!.ceiling!);
    expect(findWorkPlanCard(after, plan.id)?.card.closed).toBe('done');
    const last = after.conversation.at(-1)!;
    // One approval, one message: the pages and the cover in one row, and one line that says it is finished and what it cost.
    expect(last.text).toMatch(/^Your comic is finished\. It cost [^\n]+ in all\.\n\nI couldn't check pages 1 to 3, so have a look at them yourself\.$/);
    expect(last.cards!.map((c) => c.type)).toEqual(['renders']);
    expect((last.cards![0] as Extract<Card, { type: 'renders' }>).targets.map((t) => t.kind)).toEqual(['page', 'page', 'page', 'cover']);
    expect(after.conversation.filter((m) => m.runAt === runAt)).toHaveLength(1);
    expect(last.runAt).toBe(runAt);
    // No gate was ever opened: the plan's Approve was the approval.
    expect(after.gate?.status === 'open').toBe(false);
    // Nothing left: no further plan. One step left (a cover out of date): start it directly, no plan.
    expect(await proposeWorkPlan(ctx, 'run')).toMatchObject({ ok: false, reason: expect.stringMatching(/^Nothing is left/) });
    const coverOnly = newSession({ ...after, workPlan: undefined, cover: { ...after.cover, render: emptyRender() } });
    expect(await proposeWorkPlan(testContext(coverOnly), 'run')).toMatchObject({ ok: false, reason: expect.stringMatching(/^One step is left/) });
    expect(workPlanOffered(coverOnly.doc)).toBe(false);
  });

  it('a card showing an old price re-offers the plan priced now and starts nothing', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const outcome = await approve(ctx, plan, { quotedUsd: planTotalUsd(plan.steps) / 3 });
    expect(outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    const fresh = session.doc.workPlan!;
    expect(fresh.id).not.toBe(plan.id);
    expect(fresh).toMatchObject({ status: 'proposed', stop: { reason: 'price' } });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
  });

  it('a plan that grew since it was offered is offered again with the new work; nothing starts', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    session.commit([{ op: 'character', id: 'c_zara', patch: { id: 'c_zara', name: 'Zara', tier: 'lead', look: { summary: 'A tall pilot in a blue jacket' }, refs: [], sheet: emptyRender() } }], { origin: 'user' });
    const outcome = await approve(ctx, plan);
    expect(outcome.status).toBe('blocked');
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ status: 'proposed', stop: { reason: 'grew' } });
    expect(session.doc.workPlan!.steps[0]).toMatchObject({ kind: 'sheets', count: 3 });
  });

  it('MA’s check: not enough allowance for the whole plan starts nothing and offers it again with what is left', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { caps: GOVERNED(0.5) });
    const plan = await offered(ctx);
    const outcome = await approve(ctx, plan, {}, { ...USER, caps: GOVERNED(0.5) });
    expect(outcome).toMatchObject({ status: 'blocked', code: 'BILLING_DENIED' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ status: 'proposed', stop: { reason: 'credit' } });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
    for (const m of session.doc.conversation) expect(m.text ?? '').not.toMatch(/\$|¢/);
    // DreamStream's allowance: the ways out are the allowance's (no key to switch, no self-serve top-up).
    const fresh = findWorkPlanCard(session.doc, session.doc.workPlan!.id)!.msg.text ?? '';
    expect(fresh).toMatch(/Ask for a top-up or use your own key, then approve\.$/);
    expect(fresh).not.toMatch(/switch key/);
  });

  it('a young creator short of allowance reads drawing time and "Ask a grown-up for more", never a top-up or a key', async () => {
    const session = newSession(plannedDoc());
    const caps = { ...GOVERNED(0.5), youngCreator: true as const };
    const ctx = testContext(session, { caps });
    const plan = await offered(ctx);
    const outcome = await approve(ctx, plan, {}, { ...USER, caps });
    expect(outcome).toMatchObject({ status: 'blocked', code: 'BILLING_DENIED' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    const fresh = findWorkPlanCard(session.doc, session.doc.workPlan!.id)!.msg.text ?? '';
    expect(fresh).toMatch(/drawing time/);
    expect(fresh).toMatch(/Ask a grown-up for more, then approve\.$/);
    expect(fresh).not.toMatch(/credit|top-up|own key|switch key|\$|¢/i);
  });

  it('the plan’s messages read everyday words in every voice ("your characters", never "cast sheets" or "panels")', async () => {
    const session = newSession(plannedDoc());
    const caps: StudioCaps = { ...DEFAULT_CAPS, simple: true, youngCreator: true };
    const ctx = testContext(session, { caps });
    const plan = await offered(ctx);
    const offer = findWorkPlanCard(session.doc, plan.id)!.msg.text ?? '';
    // The steps and the price are the card's: the message never says them a second time.
    expect(offer).toMatch(/Nothing is spent until you approve\.$/);
    expect(offer).not.toMatch(/\bcast sheets?\b|\bpanels?\b|\$|≈/i);
    // The stop's message beside the fresh card too.
    const pagesRow = plan.steps.find((s) => s.kind === 'pages')!;
    await approve(ctx, plan, { checkpoints: [pagesRow.id] }, { ...USER, caps });
    const fresh = findWorkPlanCard(session.doc, session.doc.workPlan!.id)!.msg.text ?? '';
    expect(fresh).toMatch(/^Here are your characters, as you asked/);
    const adult = newSession(plannedDoc());
    const adultPlan = await offered(testContext(adult));
    expect(findWorkPlanCard(adult.doc, adultPlan.id)!.msg.text).toBe(offer);
  });

  it('the comic’s budget cap: the at-most total must fit before anything starts (Raise the budget)', async () => {
    const doc = plannedDoc();
    doc.settings = { ...doc.settings, budgetUsd: 0.05 };
    const session = newSession(doc);
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const outcome = await approve(ctx, plan);
    expect(outcome).toMatchObject({ status: 'blocked', code: 'BUDGET_EXCEEDED' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'proposed' });
    expect(session.doc.conversation.at(-1)?.nextSteps?.map((s) => s.label)).toContain('Raise the budget');
  });

  it('a second Approve meanwhile starts nothing more: one run, every row drawn once', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const press = () => startAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps) }, USER);
    const [a, b] = await Promise.all([press(), press()]);
    await Promise.all([a.done, b.done]);
    await ctx.settled();
    expect([a, b].filter((s) => /^Approved: 4 steps/.test(s.outcome.message ?? ''))).toHaveLength(1);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
    expect(ctx.imagesFake.calls).toHaveLength(6);
  });

  it('Not now pressed while Approve checks the balance wins: nothing starts and the card reads Not now', async () => {
    const session = newSession(plannedDoc());
    const caps = GOVERNED(80);
    const ctx = testContext(session, { caps });
    const plan = await offered(ctx);
    // The balance read is where Approve waits on the network: another tab answers Not now right then.
    let answer: (() => void) | null = () => void declineWorkPlan(ctx, plan.id);
    Object.defineProperty(caps.usage!, 'pctLeft', {
      configurable: true,
      get() {
        const now = answer;
        answer = null;
        now?.();
        return 80;
      }
    });
    const outcome = await approve(ctx, plan, {}, { ...USER, caps });
    expect(answer).toBeNull();
    expect(outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'declined' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('declined');
  });

  it('a free pick that re-quotes the card while Approve checks the balance: nothing starts, a fresh card priced now', async () => {
    const session = newSession(plannedDoc());
    const caps = GOVERNED(80);
    const ctx = testContext(session, { caps });
    const plan = await offered(ctx);
    // The balance read is where Approve waits on the network: a Length pick in another tab re-quotes the offered card
    // in place right then (refreshOfferedBook: same plan id, more pages, a higher price).
    let requote: (() => void) | null = () => {
      const now = session.doc.workPlan!;
      const steps = now.steps.map((s) => (s.kind === 'pages' ? { ...s, count: (s.count ?? 1) + 2, usd: s.usd * 1.5, ...(s.maxUsd !== undefined ? { maxUsd: s.maxUsd * 1.5 } : {}) } : s));
      session.commit([{ op: 'work_plan', plan: { ...now, steps } }], { origin: 'job' });
    };
    Object.defineProperty(caps.usage!, 'pctLeft', {
      configurable: true,
      get() {
        const now = requote;
        requote = null;
        now?.();
        return 80;
      }
    });
    const outcome = await approve(ctx, plan, {}, { ...USER, caps });
    expect(requote).toBeNull();
    expect(outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    await ctx.settled();
    expect(ctx.imagesFake.calls).toHaveLength(0);
    // Never a run from the new rows under the old ceiling: a fresh card, its stop the moved price.
    const fresh = session.doc.workPlan!;
    expect(fresh.status).toBe('proposed');
    expect(fresh.id).not.toBe(plan.id);
    expect(fresh.stop?.reason).toBe('price');
    expect(fresh.approvedUsd).toBeUndefined();
  });

  it('a fresh card offered at Approve keeps the checkpoints ticked on this one', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const coverRow = plan.steps.find((s) => s.kind === 'cover')!;
    // The card showed an old price, and the creator ticked "Show me the pages first".
    await approve(ctx, plan, { quotedUsd: planTotalUsd(plan.steps) / 3, checkpoints: [coverRow.id] });
    const fresh = session.doc.workPlan!;
    expect(fresh.id).not.toBe(plan.id);
    expect(fresh.steps.find((s) => s.kind === 'cover')?.checkpoint).toBe(true);
    expect(fresh.steps.filter((s) => s.checkpoint)).toHaveLength(1);
  });

  it('one step left when the card’s price is old: a fresh one-row card, never a card that refuses every Approve', async () => {
    const first = newSession(plannedDoc());
    const plan = await offered(testContext(first));
    // The sheets and the pages were drawn another way meanwhile; only the cover is left.
    const session = newSession(drawnSince(first.doc, { pages: true }));
    const ctx = testContext(session);
    const outcome = await approve(ctx, plan, { quotedUsd: planTotalUsd(plan.steps) / 3 });
    expect(outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    const fresh = session.doc.workPlan!;
    expect(fresh).toMatchObject({ status: 'proposed', stop: { reason: 'price' } });
    expect(kinds(fresh)).toEqual(['cover', 'ready']);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
    // And it runs.
    await approve(ctx, fresh);
    expect(session.doc.workPlan).toMatchObject({ id: fresh.id, status: 'done' });
    expect(ctx.imagesFake.calls).toHaveLength(1);
  });

  it('nothing left when the card’s price is old: the offer ends (its card reads ended), nothing starts', async () => {
    const first = newSession(plannedDoc());
    const plan = await offered(testContext(first));
    const session = newSession(drawnSince(first.doc, { pages: true, cover: true }));
    const ctx = testContext(session);
    const outcome = await approve(ctx, plan, { quotedUsd: planTotalUsd(plan.steps) / 3 });
    expect(outcome.status).toBe('blocked');
    expect(outcome.message).toMatch(/^Everything is drawn already\. Nothing was started\./);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'declined' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('ended');
    // A second Approve on the same card is answered, not refused the same way forever.
    expect(await approve(ctx, plan)).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: expect.stringMatching(/already answered/) });
  });

  it('Not now ends the offer for free; the card reads declined', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const started = await startAction(ctx, { type: 'decline_work_plan', planId: plan.id }, USER);
    expect(started.outcome.status).toBe('done');
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'declined' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('declined');
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });
});

describe('stops', () => {
  it('checkpoint: the run stops where the person asked, posts the rest on a fresh card, and Approve carries on', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const pagesRow = plan.steps.find((s) => s.kind === 'pages')!;
    await approve(ctx, plan, { checkpoints: [pagesRow.id] });
    // Sheets ran; the pages did not.
    expect(ctx.imagesFake.calls).toHaveLength(2);
    expect(session.doc.cast.every((c) => c.sheet.status === 'ready')).toBe(true);
    const fresh = session.doc.workPlan!;
    expect(fresh.id).not.toBe(plan.id);
    expect(fresh).toMatchObject({ status: 'proposed', stop: { reason: 'checkpoint' } });
    expect(kinds(fresh)).toEqual(['pages', 'cover', 'ready']);
    expect(fresh.steps.some((s) => s.checkpoint)).toBe(false);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
    expect(findWorkPlanCard(session.doc, fresh.id)?.msg.text).toMatch(/^Here are your characters, as you asked/);
    // The second Approve runs the rest.
    await approve(ctx, fresh);
    expect(ctx.imagesFake.calls).toHaveLength(6);
    expect(session.doc.workPlan).toMatchObject({ id: fresh.id, status: 'done' });
  });

  it.each<[string, (doc: ComicDoc) => DocOp, string, string]>([
    ['the title, while the cover was drawn', () => ({ op: 'cover', patch: { title: 'Another title' } }), 'Draw the cover again', 'render_cover'],
    ['a drawn page, while the cover was drawn', (d) => ({ op: 'page_panels', id: d.pages[0].id, panels: d.pages[0].panels.map((p, n) => (n ? p : { ...p, action: 'Everyone runs for the roof' })) }), 'Redraw the changed pages', 'render_pages']
  ])('changed by the person: %s. What they approved is told as drawn, never as unfinished and never as a finished comic', async (_what, change, label, type) => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      // 2 characters, 3 pages, then the cover.
      if (i === 5) session.commit([change(session.doc)], { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(session.doc.workPlan).toMatchObject({ status: 'done' });
    const { text } = session.doc.conversation.at(-1)!;
    expect(text).toMatch(/^That is everything you approved\. It cost /);
    expect(text).not.toMatch(/finished|didn.t finish|Resume/);
    // The same approval never pays for a second drawing of it: the reply offers it, first, with its price.
    expect(ctx.imagesFake.calls).toHaveLength(6);
    const [first] = session.doc.conversation.at(-1)!.nextSteps ?? [];
    expect(first).toMatchObject({ label, action: { type } });
    expect(first.usd).toBeGreaterThan(0);
  });

  it('new clothes while the character pictures are drawn: the pages wait for the price with the new picture in it', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.commit([{ op: 'character', id: 'c_maya', patch: { look: { ...session.doc.cast[0].look, outfit: 'a blue coat' } } }], { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    // Both pictures were drawn once; the one that no longer matches is asked about, with everything after it.
    expect(ctx.imagesFake.calls).toHaveLength(2);
    expect(session.doc.workPlan).toMatchObject({ status: 'proposed', stop: { reason: 'grew' } });
    expect(session.doc.workPlan!.steps.map((s) => s.label)).toEqual(['Character pictures (1)', 'Draw 3 pages', 'Cover', 'Ready to publish']);
    const { text } = session.doc.conversation.at(-1)!;
    expect(text).toMatch(/Maya looks different now, so a new picture of them comes first\./i);
    expect(text).toMatch(/Nothing more starts until you approve the rest\.$/);
  });

  it('new clothes while page 1 is drawn: the pages under way finish, and the cover waits instead of being drawn in the old ones and paid for twice', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      // 2 characters, then the pages.
      if (i === 2) session.commit(withPictureMarks(session.doc, [{ op: 'character', id: 'c_maya', patch: { look: { ...session.doc.cast[0].look, outfit: 'a blue coat' } } }]), { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(session.doc.cover.render.asset).toBeUndefined();
    const fresh = session.doc.workPlan!;
    expect(fresh).toMatchObject({ status: 'proposed', stop: { reason: 'grew' } });
    expect(kinds(fresh)).toEqual(['sheets', 'pages', 'cover', 'ready']);
    expect(fresh.steps[0].label).toBe('Character pictures (1)');
    // Approving the rest leaves nothing behind: every picture shows the new coat.
    await approve(ctx, fresh);
    expect(session.doc.workPlan).toMatchObject({ id: fresh.id, status: 'done' });
    expect(session.doc.pages.some((p) => isPageStale(session.doc, p)) || coverOutOfDate(session.doc)).toBe(false);
  });

  it('the Book card’s run: the rest is offered as a run of its own, which stays up, comes back when asked for, and finishes the comic', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 2) session.commit(withPictureMarks(session.doc, [{ op: 'character', id: 'c_maya', patch: { look: { ...session.doc.cast[0].look, outfit: 'a blue coat' } } }]), { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx, 'book');
    await approve(ctx, plan);
    const fresh = session.doc.workPlan!;
    expect(fresh).toMatchObject({ kind: 'run', status: 'proposed', stop: { reason: 'grew' } });
    expect(premiereDue(session.doc)).toBe(false); // no "Your comic is ready" without its cover
    // A free change does not take the card away, and asking for the drawing shows it.
    expect(await refreshOfferedBook(ctx)).toMatchObject({ closed: false });
    expect(session.doc.workPlan).toMatchObject({ id: fresh.id, status: 'proposed' });
    expect((await offerForReply(ctx, { before: session.doc, cards: [], wanted: true })).state).not.toBe('closed');
    await approve(ctx, session.doc.workPlan!);
    expect(session.doc.workPlan).toMatchObject({ status: 'done' });
    expect(session.doc.cover.render.status).toBe('ready');
    expect(coverOutOfDate(session.doc)).toBe(false);
  });

  it('credit: MA’s check before a paid row stops the run and offers the rest, worded as a share', async () => {
    const session = newSession(plannedDoc());
    const caps = GOVERNED(80);
    const ctx = testContext(session, { caps });
    // The allowance runs low while the cast sheets draw (another tab spent it).
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) caps.usage!.pctLeft = 0.2;
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan, {}, { ...USER, caps });
    expect(ctx.imagesFake.calls).toHaveLength(2);
    const fresh = session.doc.workPlan!;
    expect(fresh).toMatchObject({ status: 'proposed', stop: { reason: 'credit' } });
    expect(kinds(fresh)).toEqual(['pages', 'cover', 'ready']);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
    for (const m of session.doc.conversation) expect(m.text ?? '').not.toMatch(/\$|¢/);
    const words = findWorkPlanCard(session.doc, fresh.id)!.msg.text ?? '';
    expect(words).toContain('drawing 3 pages');
    expect(words).toMatch(/Ask for a top-up or use your own key, then approve the rest\.$/);
  });

  it('a step whose price moved at its own start opens no gate of its own: one thing to approve, never a gate beside the plan card', async () => {
    // The run's step, started the way runRow starts it, carrying a quote the price has since moved past.
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const stepped = await startAction(ctx, { type: 'render_sheets', quotedUsd: 0.0001 }, { ...USER, planStep: true });
    await stepped.done;
    expect(stepped.outcome).toMatchObject({ status: 'gated', gate: { reason: 'policy' } });
    expect(session.doc.gate?.status === 'open').toBe(false);
    expect(cardsOf(session.doc).some((c) => c.type === 'gate')).toBe(false);
    expect(session.doc.conversation).toHaveLength(0);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    // The same stale quote outside a plan still opens its gate card, priced now.
    const direct = await startAction(ctx, { type: 'render_sheets', quotedUsd: 0.0001 }, USER);
    await direct.done;
    expect(direct.outcome.status).toBe('gated');
    expect(session.doc.gate?.status).toBe('open');
    expect(cardsOf(session.doc).filter((c) => c.type === 'gate')).toHaveLength(1);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('budget: a cap lowered mid-run pauses before the next paid row; the card carries Resume, the message Raise the budget', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.commit([{ op: 'settings', patch: { budgetUsd: 0.2 } }], { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(ctx.imagesFake.calls).toHaveLength(2);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused', stop: { reason: 'budget' } });
    const last = session.doc.conversation.at(-1)!;
    expect((last.nextSteps || []).map((s) => s.label)).toEqual(['Raise the budget']);
    expect(last.text).toMatch(/Raise the budget, then tap Resume\.$/);
    // The card stays the paused plan's live home (Resume, End plan), not stamped.
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBeUndefined();
  });

  it('Stop pauses the plan; Resume on its card finishes it under the same approval', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.abort.abort();
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused', stop: { reason: 'stopped' } });
    const drawnBefore = ctx.imagesFake.calls.length;
    expect(drawnBefore).toBeLessThanOrEqual(2);
    const last = session.doc.conversation.at(-1)!;
    expect(last.text).toMatch(/\n\nI stopped before .*Tap Resume to carry on\.$/);
    // No chip: a chip vanishes once anything else is posted. The card, live while the plan is paused, carries Resume.
    expect(last.nextSteps ?? []).toEqual([]);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBeUndefined();

    const approvedAt = session.doc.workPlan!.approvedAt;
    expect(approvedAt).toEqual(expect.any(Number));
    session.resetAbort();
    ctx.imagesFake.behave = undefined;
    const resumed = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id }, USER);
    await resumed.done;
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
    expect(session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
    expect(session.doc.workPlan!.approvedAt).toBe(approvedAt);
    // Nothing was drawn twice: what Stop let finish is kept.
    expect(ctx.imagesFake.calls).toHaveLength(6);
  });

  it('Resume at a row the person asked to see first is their go-ahead for it: it runs, never a second card to approve', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    // The cap drops while the cast sheets draw: the run pauses right before the pages row the person ticked "Show me first" on.
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.commit([{ op: 'settings', patch: { budgetUsd: 0.2 } }], { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    const pagesRow = plan.steps.find((s) => s.kind === 'pages')!;
    await approve(ctx, plan, { checkpoints: [pagesRow.id] });
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused', stop: { reason: 'budget', stepId: pagesRow.id } });
    expect(ctx.imagesFake.calls).toHaveLength(2);
    // They see the cast sheets now, raise the budget and press Resume: the pages draw under the same approval.
    ctx.imagesFake.behave = undefined;
    session.commit([{ op: 'settings', patch: { budgetUsd: 50 } }], { origin: 'user' });
    const resumed = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id }, USER);
    await resumed.done;
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
    expect(planCards(session.doc)).toHaveLength(1);
    expect(ctx.imagesFake.calls).toHaveLength(6);
  });

  it('a row that failed past its checkpoint is tried again on Resume, not held at the checkpoint again', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const pagesRow = plan.steps.find((s) => s.kind === 'pages')!;
    // The person passed the checkpoint (the run went on past it), then the pages row started and did not finish.
    const paused: WorkPlan = {
      ...plan,
      status: 'paused',
      approvedAt: Date.now(),
      approvedUsd: planMaxUsd(plan.steps),
      ceiling: planMaxUsd(plan.steps) * 2,
      steps: plan.steps.map((s) => (s.kind === 'sheets' ? { ...s, status: 'done' as const } : s.id === pagesRow.id ? { ...s, checkpoint: true } : s)),
      stop: { reason: 'failed', stepId: pagesRow.id, at: Date.now() }
    };
    session.commit([{ op: 'work_plan', plan: paused }], { origin: 'job' });
    session.commit(
      session.doc.cast.map((c) => ({ op: 'character' as const, id: c.id, patch: { sheet: READY() } })),
      { origin: 'job' }
    );
    const resumed = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id }, USER);
    await resumed.done;
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
    expect(session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
    expect(planCards(session.doc)).toHaveLength(1);
  });

  it('Resume carries the rest its card showed: a rest past that quote keeps the plan paused; the shown rest resumes', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.abort.abort();
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused' });
    session.resetAbort();
    ctx.imagesFake.behave = undefined;
    const drawn = ctx.imagesFake.calls.length;
    const rest = planTotalUsd(remainingSteps(session.doc.workPlan!));
    expect(rest).toBeGreaterThan(0.05);

    // A card that showed far less than what is left (an older read): nothing resumes, the plan stays paused.
    const stale = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id, quotedUsd: Math.round(rest * 40) / 100 }, USER);
    await stale.done;
    expect(stale.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(stale.outcome.message).toMatch(/costs more than the card showed.*nothing started/);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused' });
    expect(ctx.imagesFake.calls).toHaveLength(drawn);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBeUndefined();

    // The rest the card shows now resumes under the same approval.
    const resumed = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id, quotedUsd: rest }, USER);
    await resumed.done;
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
  });

  it('End plan on a paused plan: nothing more runs, what it made is kept, the card reads ended (never "Nothing was spent")', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 1) session.abort.abort();
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'paused' });
    const drawn = ctx.imagesFake.calls.length;
    session.resetAbort();
    const ended = await startAction(ctx, { type: 'decline_work_plan', planId: plan.id }, USER);
    await ended.done;
    await ctx.settled();
    expect(ended.outcome.status).toBe('done');
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'declined' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('ended');
    expect(ctx.imagesFake.calls).toHaveLength(drawn);
    expect(session.doc.cast.filter((c) => c.sheet.status === 'ready').length).toBeGreaterThan(0);
    // Resume after End starts nothing.
    const resumed = await startAction(ctx, { type: 'resume_work_plan', planId: plan.id }, USER);
    expect(resumed.outcome.status).toBe('blocked');
    expect(ctx.imagesFake.calls).toHaveLength(drawn);
  });

  it('a restart finds a running plan paused with Resume (never resumes spend by itself)', async () => {
    const plan = await offered(testContext(newSession(plannedDoc())));
    const running: WorkPlan = { ...plan, status: 'running', steps: plan.steps.map((s, i) => (i === 0 ? { ...s, status: 'running' } : s)) };
    const ops = recoveryOps({ ...plannedDoc(), workPlan: running }, { now: 1_800_000_000_000, allInFlight: true });
    const op = ops.find((o) => o.op === 'work_plan');
    expect(op).toMatchObject({ op: 'work_plan', plan: { status: 'paused', stop: { reason: 'stopped' } } });
    expect((op as { plan: WorkPlan }).plan.steps[0].status).toBe('todo');
    // It says so in the conversation, dated to the run it belongs to.
    const said = ops.find((o) => o.op === 'message');
    expect(said).toMatchObject({ op: 'message', msg: { role: 'assistant', text: WORK_PLAN_RESTART_TEXT } });
    expect(ops.indexOf(said!)).toBeGreaterThan(ops.indexOf(op!));
    const dated = recoveryOps({ ...plannedDoc(), workPlan: { ...running, approvedAt: 1_700_000_000_123 } }, { now: 1_800_000_000_000, allInFlight: true });
    expect(dated.find((o) => o.op === 'message')).toMatchObject({ msg: { runAt: 1_700_000_000_123 } });
    expect(recoveryOps({ ...plannedDoc(), workPlan: running }, { now: 1, allInFlight: false }).some((o) => o.op === 'work_plan')).toBe(false);
  });
});

describe('what a row counts as its own', () => {
  it('a row counts its own drawings (and a pages row its checks and the sheets it draws first), never a chat or an edit', () => {
    const doc = plannedDoc();
    const entry = (id: string, kind: SpendEntry['kind'], extra: Partial<SpendEntry> = {}): SpendEntry =>
      ({ id, at: 1, kind, label: id, usd: 0.01, ...extra }) as SpendEntry;
    const entries = [
      entry('chat', 'chat'),
      entry('edit', 'edit'),
      entry('writer', 'plan'),
      entry('sheet', 'sheet', { target: 'sheet:c_maya' }),
      entry('place', 'sheet', { target: 'place:pl_market' }),
      entry('page', 'page', { target: 'page:pg_2' }),
      entry('check', 'qc', { label: 'Check page 2' }),
      entry('cover', 'cover')
    ];
    const own = (kind: 'plan' | 'sheets' | 'pages' | 'cover' | 'ready') => entries.filter(rowSpendOf(doc, { kind })).map((e) => e.id);
    expect(own('plan')).toEqual(['writer']);
    expect(own('sheets')).toEqual(['sheet']);
    expect(own('pages')).toEqual(['sheet', 'page', 'check']);
    expect(own('cover')).toEqual(['cover']);
    expect(own('ready')).toEqual([]);
  });

  it('a Director chat while a row runs is not the plan’s spend', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    // While the first cast sheet draws, the creator chats (a text spend of their own).
    ctx.imagesFake.behave = (_req, i) => {
      if (i === 0) session.commit([{ op: 'spend', entry: { id: 'chat_1', at: Date.now(), kind: 'chat', label: 'Director reply', usd: 0.5, byok: false, estimated: false } }], { origin: 'user' });
      return undefined;
    };
    const plan = await offered(ctx);
    await approve(ctx, plan);
    const after = session.doc.workPlan!;
    expect(after.status).toBe('done');
    const sheets = after.steps.find((s) => s.kind === 'sheets')!;
    expect(sheets.spentUsd).toBeGreaterThan(0);
    expect(sheets.spentUsd).toBeLessThan(0.5);
  });
});

describe('done', () => {
  it('pages the plan-fit check held back are named with their free fixes, never "ready to publish"', async () => {
    const doc = plannedDoc();
    doc.pages = [doc.pages[0], doc.pages[1], overfullPage(3)];
    const session = newSession(doc);
    const ctx = testContext(session);
    const plan = await offered(ctx);
    expect(plan.steps.find((s) => s.kind === 'pages')).toMatchObject({ count: 2 });
    await approve(ctx, plan);
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'done' });
    expect(session.doc.pages.find((p) => p.id === 'pg_3')?.render.status).not.toBe('ready');
    const last = session.doc.conversation.at(-1)!;
    expect(last.text).toMatch(/^I drew everything I could\./m);
    expect(last.text).toContain("Page 3 isn't drawn yet");
    expect(last.text).not.toMatch(/ready to read and publish/);
  });
});
