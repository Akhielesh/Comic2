// @vitest-environment node
// One offer, one Approve (docs/features/simple-creation.md § One offer): the comic has one Book card from its first story
// until every page is drawn. A reply that changes the book carries the card, committed with it; a free edit prices it again
// where it is; an answer given while a price was being worked out always wins; nothing is approved while the pages are being
// written or a look is out to pick; a restart never leaves an offer nobody can see. Invented stories, scripted model replies
// and fake pictures only: no network, no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { createEmptyDoc, emptyRender, type Card, type ComicDoc, type Gate, type WorkPlan, type WorkPlanCard } from '../../../shared/comic/doc.js';
import type { DocOp } from '../../../shared/comic/ops.js';
import { comicStage } from '../../../shared/comic/stage.js';
import { needsYouOf } from '../../../shared/comic/attention.js';
import { OFFER_WAIT_WORDS, offerOpen, offerWaits, planTotalUsd } from '../../../shared/comic/workPlan.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS, nextStepsFor, startAction, type RunActionOptions } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep, type TestContext } from './orchestrator.fakes.js';
import { recoveryOps, WORK_PLAN_CARD_AGAIN_TEXT } from './session.js';
import { answerWithBook, asksForBook, declineWorkPlan, findWorkPlanCard, offerAfterPages, offerForReply, proposeWorkPlan, refreshOfferedBook } from './workPlan.js';

const T0 = 1_700_000_000_000;
const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const YOUNG: StudioCaps = { ...SIMPLE, youngCreator: true };
const GOVERNED: StudioCaps = { ...SIMPLE, usage: { governed: true, pctLeft: 60, exhausted: false, pctPerStandardPage: 1 } };
const USER: RunActionOptions = { confirmed: true, origin: 'user' };
const READY = () => ({ ...emptyRender(), status: 'ready' as const, asset: { path: 'drawn.webp', source: 'generated' as const, at: 1 } });

/** An idea captured, nothing written: a lead and a friend, a sample look, six pages asked for. */
const idea = (over: Partial<ComicDoc> = {}): ComicDoc => {
  const d = createEmptyDoc('one_offer', 'The Whistling Whale', T0);
  d.brief = { ...d.brief, premise: 'A whale who cannot sing learns to whistle from a kettle.' };
  d.format = { ...d.format, pageCount: 6 };
  d.style = { ...d.style, status: 'drafted', presetId: 'ligne-claire', name: 'Ligne claire', spec: 'Even outlines, flat colours.' };
  d.cast = [
    { id: 'c_wim', name: 'Wim', tier: 'lead', look: { summary: 'A round blue whale' }, refs: [], sheet: emptyRender() },
    { id: 'c_ket', name: 'Ket', tier: 'support', look: { summary: 'A dented copper kettle' }, refs: [], sheet: emptyRender() }
  ];
  return { ...d, ...over };
};
const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
const lastReply = (doc: ComicDoc) => [...doc.conversation].reverse().find((m) => m.role === 'assistant')!;
const bookCards = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []).filter((c): c is WorkPlanCard => c.type === 'work_plan');
const openCards = (doc: ComicDoc) => bookCards(doc).filter((c) => !c.closed);
const chips = (doc: ComicDoc) => (lastReply(doc).nextSteps ?? []).map((s) => s.label);
async function offered(ctx: TestContext): Promise<WorkPlan> {
  const out = await proposeWorkPlan(ctx, 'book', { origin: 'job' });
  if (!out.ok) throw new Error(out.reason);
  return out.plan;
}
async function say(ctx: TestContext, text: string) {
  await runDirectorTurn(ctx, { text, attachments: [] });
  await ctx.settled();
}
const approveOf = (plan: WorkPlan, over: Record<string, unknown> = {}) => ({ type: 'approve_work_plan' as const, planId: plan.id, quotedUsd: planTotalUsd(plan.steps), ...over });
/** Someone else (another tab) does this at the moment the balance is read, where an offer waits on the network. */
const whileThePriceIsWorkedOut = (caps: StudioCaps, what: () => void): StudioCaps => {
  let todo: (() => void) | null = what;
  const usage = { ...caps.usage! };
  Object.defineProperty(usage, 'pctLeft', {
    configurable: true,
    enumerable: true,
    get() {
      const now = todo;
      todo = null;
      now?.();
      return 60;
    }
  });
  return { ...caps, usage };
};

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('the reply carries the card', () => {
  it('the first story ends on the Book card with what the studio picked in one sentence, committed with the reply in one step', async () => {
    const session = newSession(createEmptyDoc('one_offer', 'Untitled comic', T0));
    const llm = scriptedLlm({
      director: [
        call('update_brief', { premise: 'A whale who cannot sing learns to whistle from a kettle.' }),
        { text: 'Wim is a whale who cannot sing. One foggy night he hears a kettle whistle, and swims to find it. If he cannot learn before the storm, the boats will not hear him.' }
      ]
    });
    const ctx = testContext(session, { llm, caps: SIMPLE });
    await say(ctx, 'A whale who cannot sing learns to whistle from an old kettle');
    const reply = lastReply(session.doc);
    expect(openCards(session.doc)).toHaveLength(1);
    expect(reply.cards?.some((c) => c.type === 'work_plan')).toBe(true);
    expect(reply.text).toMatch(/I picked \d+ pages? and .+ for you\./);
    expect(reply.text).not.toMatch(/\$|%|\btap\b/i);
    // One event carries the plan and the reply with its card: a restart in between leaves neither without the other.
    const commit = ctx.events.filter((e) => e.type === 'ops').find((e) => e.type === 'ops' && e.ops.some((o) => o.op === 'work_plan'));
    expect(commit && commit.type === 'ops' && commit.ops.some((o) => o.op === 'message' && o.msg.cards?.some((c) => c.type === 'work_plan'))).toBe(true);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('a reply that asks something carries no card; the card comes with the answer', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const asked = await offerForReply(ctx, { before: session.doc, cards: [], asks: true });
    expect(asked).toMatchObject({ cards: [], ops: [], state: 'none' });
    const answered = await offerForReply(ctx, { before: session.doc, cards: [] });
    expect(answered.state).toBe('offered');
    expect(answered.cards).toHaveLength(1);
  });

  it('a price that moves while the reply asks something is said in that reply, before its question', async () => {
    const session = newSession(idea());
    const llm = scriptedLlm({ director: [call('set_format', { pageCount: 10 }), call('ask_user', { question: 'Should the whale have a friend?', options: ['A gull', 'Nobody'] }), { text: 'Ten pages gives the storm room. Should the whale have a friend?' }] });
    const ctx = testContext(session, { llm, caps: GOVERNED });
    const first = await offered(ctx);
    await say(ctx, 'make it 10 pages');
    const reply = lastReply(session.doc);
    // The card stays where it is, with its new price and why; the reply says both prices once and still ends on its question.
    expect(session.doc.workPlan).toMatchObject({ id: first.id, status: 'proposed', was: { usd: planTotalUsd(first.steps), reason: 'pages', n: 10 } });
    expect(reply.cards?.some((c) => c.type === 'work_plan') ?? false).toBe(false);
    expect(reply.text).toMatch(/It has 10 pages to draw now, so your book went from [^$]*\d%[^$]* to [^$]*\d%[^$]*\. Should the whale have a friend\?$/);
  });

  it('a question that changes no price adds no line about one', async () => {
    const session = newSession(idea());
    const llm = scriptedLlm({ director: [{ text: 'The kettle is old and brave. Should the whale have a friend?' }] });
    const ctx = testContext(session, { llm, caps: SIMPLE });
    await offered(ctx);
    await say(ctx, 'tell me about the kettle');
    expect(lastReply(session.doc).text).toBe('The kettle is old and brave. Should the whale have a friend?');
  });

  it('nothing is committed by the offer itself: its ops wait for the reply', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const rev = session.doc.rev;
    const out = await offerForReply(ctx, { before: session.doc, cards: [] });
    expect(session.doc.rev).toBe(rev);
    expect(session.doc.workPlan).toBeUndefined();
    session.commit(out.ops, { origin: 'director' });
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
  });

  it('a reply that changed the book moves the card into it: one open card, the old one closed, and how the price changed', async () => {
    const session = newSession(idea());
    const llm = scriptedLlm({ director: [call('set_format', { pageCount: 10 }), { text: 'Ten pages gives the storm room.' }] });
    const ctx = testContext(session, { llm, caps: SIMPLE });
    const first = await offered(ctx);
    await say(ctx, 'make it 10 pages');
    const now = session.doc.workPlan!;
    expect(now.id).not.toBe(first.id);
    expect(now).toMatchObject({ status: 'proposed', was: { usd: planTotalUsd(first.steps), reason: 'pages', n: 10 } });
    expect(findWorkPlanCard(session.doc, first.id)?.card.closed).toBe('replaced');
    expect(openCards(session.doc)).toHaveLength(1);
    expect(lastReply(session.doc).cards?.map((c) => c.type)).toContain('work_plan');
    expect(chips(session.doc)).not.toContain('See your book');
    // A stale tab's Approve on the old card starts nothing.
    const stale = await startAction(ctx, approveOf(first), USER);
    expect(stale.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('a price that is lower because the pages are written now needs no reason, and never a made-up one', async () => {
    const written = plannedDoc();
    // The same book before its pages were written.
    const before: ComicDoc = { ...written, pages: [], planStatus: 'none', format: { ...written.format, pageCount: written.pages.length } };
    const session = newSession(before);
    const ctx = testContext(session, { caps: SIMPLE });
    const first = await offered(ctx);
    const old = session.doc;
    const now = newSession({ ...written, workPlan: old.workPlan, conversation: old.conversation });
    const next = await offerForReply(testContext(now, { caps: SIMPLE }), { before: old, cards: [], planned: true });
    now.commit(next.ops, { origin: 'director' });
    const [from, to] = [planTotalUsd(first.steps), planTotalUsd(now.doc.workPlan!.steps)];
    expect(to).toBeLessThan(from);
    expect(now.doc.workPlan!.was).toBeUndefined();
  });

  it('a reply that changed nothing leaves the card where it is and offers one quiet way back', async () => {
    const session = newSession(idea());
    const llm = scriptedLlm({ director: [{ text: 'A kettle whistles when the steam pushes through its spout.' }] });
    const ctx = testContext(session, { llm, caps: SIMPLE });
    const first = await offered(ctx);
    await say(ctx, 'why does a kettle whistle');
    expect(session.doc.workPlan?.id).toBe(first.id);
    expect(openCards(session.doc)).toHaveLength(1);
    expect(lastReply(session.doc).cards ?? []).toEqual([]);
    const steps = lastReply(session.doc).nextSteps ?? [];
    expect(steps.filter((s) => s.label === 'See your book')).toEqual([expect.objectContaining({ client: { type: 'show_book' } })]);
    // No second paid button beside the open offer.
    expect(steps.some((s) => s.action)).toBe(false);
  });

  it('"approve" typed never spends: the card comes under the reply', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const first = await offered(ctx);
    expect(asksForBook(session.doc, 'approve')).toBe(true);
    expect(await answerWithBook(ctx, 'approve')).toBe(true);
    await ctx.settled();
    expect(session.doc.workPlan).toMatchObject({ status: 'proposed', kind: 'book' });
    expect(session.doc.workPlan!.id).not.toBe(first.id);
    expect(session.doc.conversation.at(-2)).toMatchObject({ role: 'user', text: 'approve' });
    expect(session.doc.conversation.at(-1)!.cards?.map((c) => c.type)).toEqual(['work_plan']);
    expect(ctx.llmFake.calls).toHaveLength(0);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.spend.totalUsd).toBe(0);
  });

  it.each(['approve it', 'approve all', 'approve and draw all remaining pages and the cover', 'approve and draw everything', 'draw all pages and the cover'])(
    '"%s" brings the card up at once: no reply to pay for, nothing drawn',
    async (words) => {
      const session = newSession(idea());
      const ctx = testContext(session, { caps: SIMPLE });
      await offered(ctx);
      expect(await answerWithBook(ctx, words)).toBe(true);
      expect(lastReply(session.doc).cards?.some((c) => c.type === 'work_plan')).toBe(true);
      expect(session.doc.workPlan?.status).toBe('proposed');
      expect(ctx.imagesFake.calls).toHaveLength(0);
    }
  );

  it('words about one drawing are not words about the book', () => {
    const doc = idea();
    for (const words of ['draw the cover again but darker', 'draw page 2 and the cover', 'I approve of the ending']) expect(asksForBook(doc, words), words).toBe(false);
  });

  it('a question about the price is answered by the card at once, for free; a story that mentions a price is not that question', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: GOVERNED });
    expect(await answerWithBook(ctx, 'How much will it cost?')).toBe(true);
    expect(openCards(session.doc)).toHaveLength(1);
    for (const m of session.doc.conversation) expect(m.text ?? '').not.toMatch(/\$|¢/);
    expect(await answerWithBook(ctx, 'The kettle asks how much the whale will pay for a song')).toBe(false);
    // Without a story there is no book to price: the Director answers.
    const empty = newSession(createEmptyDoc('one_offer_2', 'Untitled comic', T0));
    expect(await answerWithBook(testContext(empty, { caps: SIMPLE }), 'How much will it cost?')).toBe(false);
  });

  it('words that would just draw go to the Director while no card is up: pages already approved, under the amount they are asked about', async () => {
    const doc = plannedDoc();
    doc.planStatus = 'approved';
    doc.settings = { ...doc.settings, confirm: 'big', bigSpendUsd: 50, reviewFirstRender: false };
    const session = newSession(doc);
    const ctx = testContext(session, { caps: SIMPLE });
    expect(await answerWithBook(ctx, 'draw everything')).toBe(false);
    expect(session.doc.workPlan).toBeUndefined();
    // A question about the price is still the card; and once a card is up, its button is the only start.
    expect(await answerWithBook(ctx, 'show me the price')).toBe(true);
    expect(openCards(session.doc)).toHaveLength(1);
    expect(await answerWithBook(ctx, 'draw everything')).toBe(true);
    expect(openCards(session.doc)).toHaveLength(1);
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('an account that cannot spend gets no card it could not approve', async () => {
    const session = newSession(idea());
    const ctx = Object.assign(testContext(session, { caps: SIMPLE }), { spendBlocked: 'Your account is limited right now.' });
    expect(await answerWithBook(ctx, 'approve')).toBe(false);
    expect((await offerForReply(ctx, { before: session.doc, cards: [], wanted: true })).state).toBe('none');
    expect(session.doc.workPlan).toBeUndefined();
  });

  it('after a Stop no new card comes up by itself, but an open one follows what already changed', async () => {
    const fresh = newSession(idea());
    const freshCtx = testContext(fresh, { caps: SIMPLE });
    expect((await offerForReply(freshCtx, { before: fresh.doc, cards: [], cut: true })).state).toBe('none');
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const first = await offered(ctx);
    const before = session.doc;
    session.commit([{ op: 'format', patch: { pageCount: 9 } }], { origin: 'director' });
    const out = await offerForReply(ctx, { before, cards: [], cut: true });
    expect(out).toMatchObject({ state: 'moved', changed: true });
    session.commit(out.ops, { origin: 'director' });
    expect(session.doc.workPlan!.steps.find((s) => s.kind === 'pages')?.count).toBe(9);
    expect(findWorkPlanCard(session.doc, first.id)?.card.closed).toBe('replaced');
  });

  it('a handmade book, a running plan and the voices off with nothing offered never get a card from a reply', async () => {
    const plan = await offered(testContext(newSession(idea()), { caps: SIMPLE }));
    for (const [doc, caps] of [
      [idea({ workPlan: { ...plan, status: 'running' } }), SIMPLE],
      [idea({ workPlan: { ...plan, status: 'paused' } }), SIMPLE],
      [idea(), DEFAULT_CAPS]
    ] as const) {
      const session = newSession(doc);
      expect(await offerForReply(testContext(session, { caps }), { before: session.doc, cards: [] })).toMatchObject({ state: 'none', cards: [], ops: [] });
    }
  });
});

describe('an offer is for the comic as it is when it goes up', () => {
  it('a length picked while the price is on its way is in the price', async () => {
    const session = newSession(idea());
    const plan = await offered(testContext(session, { caps: GOVERNED }));
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'user' });
    const caps = whileThePriceIsWorkedOut(GOVERNED, () => void session.commit([{ op: 'format', patch: { pageCount: 12 } }], { origin: 'user' }));
    expect(await refreshOfferedBook(testContext(session, { caps }))).toMatchObject({ changed: true, closed: false });
    const now = session.doc.workPlan!;
    expect(now.id).toBe(plan.id);
    expect(now.steps.find((s) => s.kind === 'pages')?.count).toBe(12);
  });
});

describe('an answer always wins over a price being worked out', () => {
  it('Not now while a free edit is priced again: nothing is committed over it', async () => {
    const session = newSession(idea());
    const plan = await offered(testContext(session, { caps: GOVERNED }));
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'user' });
    const caps = whileThePriceIsWorkedOut(GOVERNED, () => void declineWorkPlan(testContext(session, { caps: GOVERNED }), plan.id));
    expect(await refreshOfferedBook(testContext(session, { caps }))).toEqual({ changed: false, closed: false });
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'declined' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('declined');
  });

  it('Approve while a reply is moving the card: the run keeps going, the reply brings no second card', async () => {
    const session = newSession(idea());
    const plan = await offered(testContext(session, { caps: GOVERNED }));
    const before = session.doc;
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'director' });
    const caps = whileThePriceIsWorkedOut(GOVERNED, () => session.commit([{ op: 'work_plan', plan: { ...session.doc.workPlan!, status: 'running' } }], { origin: 'user' }));
    const out = await offerForReply(testContext(session, { caps }), { before, cards: [], planned: true });
    expect(out).toMatchObject({ cards: [], ops: [] });
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'running' });
  });
});

describe('what the book waits for', () => {
  const gateOf = (action: Gate['action']): Gate => ({ id: 'gate_1', status: 'open', reason: 'policy', title: 'Page 1 in 3 looks', summary: '', action, estimateUsd: 0.2, imageCount: 3, createdAt: T0 }) as Gate;

  it('looks out to pick, or a paid question: Approve on a stale tab starts nothing and says why; it is back by itself', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offered(ctx);
    session.commit([{ op: 'gate', gate: gateOf({ type: 'render_style_options', pageId: 'pg_1' } as Gate['action']) }], { origin: 'job' });
    expect(offerWaits(session.doc)).toBe('looks');
    const refused = await startAction(ctx, approveOf(plan), USER);
    expect(refused.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT', message: expect.stringContaining(OFFER_WAIT_WORDS.looks) });
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'proposed' });
    // Not now on the looks: the book is ready again, with nothing stored about the wait.
    session.commit([{ op: 'gate', gate: { ...session.doc.gate!, status: 'declined' } }], { origin: 'user' });
    expect(offerWaits(session.doc)).toBeNull();
  });

  it('while the pages are being written nothing about the book can be approved, not even on an older price card', async () => {
    const session = newSession(idea());
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offered(ctx);
    (session as unknown as { planning?: unknown }).planning = { pageIds: [], since: T0 };
    const refused = await startAction(ctx, approveOf(plan), USER);
    expect(refused.outcome).toMatchObject({ status: 'blocked', message: expect.stringContaining('writing the pages now') });
    // A comic from before the Book card: a price card for its pages is open while they are written again.
    const old = newSession(plannedDoc());
    const oldCtx = testContext(old);
    old.commit([{ op: 'gate', gate: { ...gateOf({ type: 'render_pages' } as Gate['action']), reason: 'plan_review' } }], { origin: 'job' });
    (old as unknown as { planning?: unknown }).planning = { pageIds: ['pg_1'], since: T0 };
    const gate = await startAction(oldCtx, { type: 'approve_gate', gateId: 'gate_1' }, USER);
    await gate.done;
    expect(gate.outcome.status).toBe('blocked');
    expect(old.doc.gate?.status).toBe('open');
    expect(oldCtx.imagesFake.calls).toHaveLength(0);
  });
});

describe('beside an open offer', () => {
  it('no chip starts the writing or the drawing, and the stage says the book waits for its Approve', async () => {
    const session = newSession(plannedDoc());
    const before = nextStepsFor(session.doc).map((s) => s.action?.type);
    expect(before).toContain('render_pages');
    await offered(testContext(session));
    const now = nextStepsFor(session.doc);
    for (const s of now) expect(['render_pages', 'plan_pages', 'render_sheets', 'render_cover']).not.toContain(s.action?.type);
    expect(offerOpen(session.doc)).toBe(true);
    expect(comicStage(session.doc).next.key).toBe('review_work_plan');
    expect(needsYouOf(session.doc)).toBeTruthy();
  });

  it('every page drawn: the offer closes, and an old one left open never hides the finished comic', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const plan = await offered(ctx);
    const drawn: DocOp[] = [
      ...session.doc.pages.map((p): DocOp => ({ op: 'render', target: { kind: 'page', id: p.id }, patch: READY() })),
      ...session.doc.cast.map((c): DocOp => ({ op: 'render', target: { kind: 'sheet', id: c.id }, patch: READY() })),
      { op: 'render', target: { kind: 'cover' }, patch: READY() }
    ];
    session.commit(drawn, { origin: 'job' });
    expect(offerOpen(session.doc)).toBe(false);
    expect(comicStage(session.doc).next.key).not.toBe('review_work_plan');
    expect(await refreshOfferedBook(ctx)).toMatchObject({ changed: true, closed: true });
    expect(session.doc.workPlan).toMatchObject({ id: plan.id, status: 'replaced' });
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBe('replaced');
  });
});

describe('Not now, and back', () => {
  it('the card stays away until the person asks: "Show my book" brings a fresh one, priced now, for free', async () => {
    const session = newSession(idea());
    const llm = scriptedLlm({ director: [{ text: 'Whales are mammals, so yes.' }] });
    const ctx = testContext(session, { llm, caps: SIMPLE });
    const first = await offered(ctx);
    await startAction(ctx, { type: 'decline_work_plan', planId: first.id }, USER);
    await say(ctx, 'do whales breathe air');
    expect(openCards(session.doc)).toHaveLength(0);
    const spent = session.doc.spend.totalUsd;
    const back = await startAction(ctx, { type: 'offer_book' }, USER);
    await back.done;
    expect(back.outcome.status).toBe('done');
    expect(openCards(session.doc)).toHaveLength(1);
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(session.doc.workPlan!.id).not.toBe(first.id);
    expect(session.doc.spend.totalUsd).toBe(spent);
    // Twice is one card.
    await startAction(ctx, { type: 'offer_book' }, USER);
    expect(openCards(session.doc)).toHaveLength(1);
  });

  it('a finished comic has no book left to show: it says so and nothing is offered', async () => {
    const doc = plannedDoc();
    doc.pages.forEach((p) => (p.render = READY()));
    doc.cast.forEach((c) => (c.sheet = READY()));
    doc.cover = { ...doc.cover, render: READY() };
    const session = newSession(doc);
    const out = await startAction(testContext(session), { type: 'offer_book' }, USER);
    expect(out.outcome.status).toBe('nothing');
    expect(session.doc.workPlan).toBeUndefined();
  });
});

describe('once pages are written', () => {
  it('outside a chat turn the plan goes up with its card in the message; in one, the end of the turn brings it', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const out = await offerAfterPages(ctx, { origin: 'user' });
    expect(out!.cards).toEqual([expect.objectContaining({ type: 'work_plan', kind: 'book' })]);
    expect(session.doc.workPlan).toMatchObject({ status: 'proposed', id: (out!.cards[0] as WorkPlanCard).planId });
    // The rows are what is left: the characters, the pages, the cover. Nothing to write.
    expect(session.doc.workPlan!.steps.map((s) => s.kind)).toEqual(['sheets', 'pages', 'cover']);
    expect(out!.steps.some((s) => s.action && s.action.type !== 'patch')).toBe(false);
    const turn = newSession(plannedDoc());
    const cards: Card[] = [];
    const inTurn = await offerAfterPages(testContext(turn), { origin: 'director', collectCard: (c) => cards.push(c) });
    expect(inTurn!.cards).toEqual([]);
    expect(turn.doc.workPlan).toBeUndefined();
  });

  it('a restart between the plan and its message puts the card up, once', async () => {
    const session = newSession(plannedDoc());
    await offerAfterPages(testContext(session), { origin: 'user' });
    const plan = session.doc.workPlan!;
    const ops = recoveryOps(session.doc, { now: T0 + 5, allInFlight: true });
    const said = ops.filter((o) => o.op === 'message');
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ msg: { role: 'assistant', text: WORK_PLAN_CARD_AGAIN_TEXT, cards: [{ type: 'work_plan', planId: plan.id, kind: 'book' }] } });
    session.commit(ops, { origin: 'job' });
    expect(recoveryOps(session.doc, { now: T0 + 6, allInFlight: true }).some((o) => o.op === 'message')).toBe(false);
    // Another process may still be posting it: only a fresh load decides.
    const loose = newSession(plannedDoc());
    await offerAfterPages(testContext(loose), { origin: 'user' });
    expect(recoveryOps(loose.doc, { now: T0, allInFlight: false }).some((o) => o.op === 'message')).toBe(false);
  });

  it('an older comic’s open price for the same pages gives way to the one card', async () => {
    const session = newSession(plannedDoc());
    session.commit(
      [
        { op: 'gate', gate: { id: 'gate_old', status: 'open', reason: 'plan_review', title: 'Draw 3 pages', summary: '3 pages', action: { type: 'render_pages', pageIds: ['pg_1', 'pg_2', 'pg_3'], includeCover: true }, estimateUsd: 0.4, imageCount: 5, createdAt: T0 } as Gate },
        { op: 'message', msg: { id: 'm_gate', role: 'assistant', text: 'Your plan.', at: T0, cards: [{ type: 'gate', id: 'gc_1', gateId: 'gate_old' }] } }
      ],
      { origin: 'job' }
    );
    await offered(testContext(session));
    expect(session.doc.gate?.status).not.toBe('open');
    expect(openCards(session.doc)).toHaveLength(1);
  });

  it('"Show me the pages before you draw" goes with the writing; a tick on another row stays with its kind', async () => {
    const session = newSession(idea({ settings: { ...idea().settings, voice: 'balanced' } }));
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offered(ctx);
    // Balanced and detailed look first; the young and simple voices do not.
    expect(plan.steps.map((s) => !!s.checkpoint)).toEqual([false, true, false, false]);
    const young = await offered(testContext(newSession(idea()), { caps: YOUNG }));
    expect(young.steps.some((s) => s.checkpoint)).toBe(false);
    // A free edit keeps what the person has now.
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'user' });
    await refreshOfferedBook(ctx);
    expect(session.doc.workPlan!.steps.find((s) => s.kind === 'sheets')?.checkpoint).toBe(true);
    // The pages are there: the stop has done its work.
    session.commit([{ op: 'pages', pages: plannedDoc().pages }, { op: 'plan_status', status: 'draft' }], { origin: 'job' });
    await refreshOfferedBook(ctx);
    expect(session.doc.workPlan!.steps.some((s) => s.kind === 'plan')).toBe(false);
    expect(session.doc.workPlan!.steps.some((s) => s.checkpoint)).toBe(false);
  });
});
