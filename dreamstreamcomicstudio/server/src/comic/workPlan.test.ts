// Plan of work, the server run (docs/features/live-agent.md § Plan of work): one Approve, then every step runs off the
// previous one's completion; the stops post a fresh card (grew, price, credit, checkpoint) or pause with Resume
// (stopped, budget, failed). Synthetic docs and fakes only: no network, no paid call.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { emptyRender, type ComicDoc, type WorkPlan, type WorkPlanCard } from '../../../shared/comic/doc.js';
import { goldenBook } from '../../../shared/comic/handmade/__fixtures__/synthStory.js';
import { planMaxUsd, planTotalUsd } from '../../../shared/comic/workPlan.js';
import { startAction, type RunActionOptions } from './jobs.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { recoveryOps } from './session.js';
import { buildDirectorTools, createDirectorTurn, planCarries, workPlanOffered } from './tools.js';
import { findWorkPlanCard, proposeWorkPlan } from './workPlan.js';

const GOVERNED = (pctLeft: number): StudioCaps => ({ ...DEFAULT_CAPS, usage: { governed: true, pctLeft, exhausted: false, pctPerStandardPage: 1 } });
const USER: RunActionOptions = { confirmed: true, origin: 'user' };

const cardsOf = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []);
const planCards = (doc: ComicDoc) => cardsOf(doc).filter((c): c is WorkPlanCard => c.type === 'work_plan');
const kinds = (plan: Pick<WorkPlan, 'steps'> | undefined) => (plan?.steps || []).map((s) => s.kind);

/** Offer the planned comic's plan of work (a card in the conversation, as a card action would post it). */
async function offered(ctx: TestContext): Promise<WorkPlan> {
  const out = await proposeWorkPlan(ctx, 'run', { origin: 'job' });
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
    expect(plan.steps.map((s) => s.label)).toEqual(['Cast sheets (2)', 'Draw 3 pages', 'Cover', 'Ready to publish']);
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
  it('is free, posts one card, gates the turn and says to stop; never offered while a plan runs', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const turn = createDirectorTurn({ userText: 'make the whole comic', drawIntent: 'explicit' });
    const tool = buildDirectorTools(ctx, turn).find((t) => t.spec.function.name === 'propose_work_plan');
    expect(tool?.cost).toBe('free');
    const out = await tool!.execute({});
    expect(out).toMatch(/^Plan of work offered \(4 steps/);
    expect(out).toMatch(/Say the total in one line and stop/);
    expect(turn.gated).toBe(true);
    expect(turn.cards.filter((c) => c.type === 'work_plan')).toHaveLength(1);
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
    expect(last.text).toMatch(/^Your plan of work is done \(4 steps/);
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
    expect(findWorkPlanCard(session.doc, fresh.id)?.msg.text).toMatch(/^Here’s the cast sheets, as you asked/);
    // The second Approve runs the rest.
    await approve(ctx, fresh);
    expect(ctx.imagesFake.calls).toHaveLength(6);
    expect(session.doc.workPlan).toMatchObject({ id: fresh.id, status: 'done' });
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
  });

  it('budget: a cap lowered mid-run pauses before the next paid row with Resume and Raise the budget', async () => {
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
    const chips = session.doc.conversation.at(-1)?.nextSteps || [];
    expect(chips.map((s) => s.label)).toEqual(['Resume', 'Raise the budget']);
    expect(chips[0].action).toEqual({ type: 'resume_work_plan', planId: plan.id });
  });

  it('Stop pauses the plan with Resume; Resume finishes it under the same approval', async () => {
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
    expect(last.text).toMatch(/^Paused/);
    expect(last.nextSteps?.[0]).toMatchObject({ label: 'Resume', action: { type: 'resume_work_plan', planId: plan.id } });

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

  it('a restart finds a running plan paused with Resume (never resumes spend by itself)', async () => {
    const plan = await offered(testContext(newSession(plannedDoc())));
    const running: WorkPlan = { ...plan, status: 'running', steps: plan.steps.map((s, i) => (i === 0 ? { ...s, status: 'running' } : s)) };
    const ops = recoveryOps({ ...plannedDoc(), workPlan: running }, { now: 1_800_000_000_000, allInFlight: true });
    const op = ops.find((o) => o.op === 'work_plan');
    expect(op).toMatchObject({ op: 'work_plan', plan: { status: 'paused', stop: { reason: 'stopped' } } });
    expect((op as { plan: WorkPlan }).plan.steps[0].status).toBe('todo');
    expect(recoveryOps({ ...plannedDoc(), workPlan: running }, { now: 1, allInFlight: false }).some((o) => o.op === 'work_plan')).toBe(false);
  });
});
