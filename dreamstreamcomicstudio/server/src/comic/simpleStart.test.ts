// @vitest-environment node
// Make my comic (KID-4, docs/features/simple-creation.md § Make my comic): a Simple start's free set-up, the Director's
// SIMPLE START turn with its Book card (the 'book' plan of work), the offer re-quoted after a free pick under the same
// plan, the shorter book that fits, and "Never ask" kept off for young creators. Synthetic ideas, scripted model replies
// and fake images only: no network, $0.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { createEmptyDoc, emptyRender, type ComicDoc, type RefAsset, type WorkPlan, type WorkPlanCard } from '../../../shared/comic/doc.js';
import { planTotalUsd, scaledBookTotal } from '../../../shared/comic/workPlan.js';
import { LENGTH_CARD_TITLE } from './bookShapeTurn.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS, NEVER_ASK_YOUNG_TEXT, sanitizePatchOps, startAction } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep, type TestContext } from './orchestrator.fakes.js';
import { pickedLine, SIMPLE_SET_UP_LABEL, SIMPLE_START_RULE, simpleDefaultsFor, simpleDelegationOf, simpleStartOf, startAsked } from './simpleStart.js';
import { buildDirectorTools, createDirectorTurn, workPlanOffered } from './tools.js';
import { turnVoiceOf, voiceFor } from './voice.js';
import { logger } from '../lib/logger.js';
import { findWorkPlanCard, proposeWorkPlan, refreshOfferedBook, shortBookOf } from './workPlan.js';

const T0 = 1_700_000_000_000;
const YOUNG: StudioCaps = { ...DEFAULT_CAPS, simple: true, youngCreator: true };
const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const OFF: StudioCaps = { ...DEFAULT_CAPS, simple: false };

const blank = (brief: Partial<ComicDoc['brief']> = {}): ComicDoc => {
  const d = createEmptyDoc('simple_start', 'Untitled comic', T0);
  d.brief = { ...d.brief, ...brief };
  return d;
};
/** A Simple start's comic once the story is captured: two friends without pictures, a 4-page book, nothing written. */
const captured = (pages = 4): ComicDoc => {
  const d = blank({ premise: 'A small dragon learns to make pancakes for her friends.' });
  d.format = { ...d.format, pageCount: pages };
  d.cast = [
    { id: 'c_bo', name: 'Bo', tier: 'lead', look: { summary: 'A small green dragon with an apron' }, refs: [], sheet: emptyRender() },
    { id: 'c_tam', name: 'Tam', tier: 'support', look: { summary: 'A tall heron' }, refs: [], sheet: emptyRender() }
  ];
  return d;
};
const drawing = (n: number): RefAsset => ({ path: `refs/inbox/drawing-${n}.webp`, caption: 'a crayon dragon', photo: false, addedBy: 'user' }) as RefAsset;
const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
const lastReply = (doc: ComicDoc) => [...doc.conversation].reverse().find((m) => m.role === 'assistant')!;
const bookCards = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []).filter((c): c is WorkPlanCard => c.type === 'work_plan');
const withHint = (ctx: TestContext, start?: 'simple') => {
  ctx.hint = { surface: 'phone', input: 'touch', viewing: 'chat', ...(start ? { start } : {}) };
  return ctx;
};

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('what the studio says it picked', () => {
  const said = (text: string, over: Partial<ComicDoc['format']> = {}, caps: StudioCaps = SIMPLE) => {
    const doc = blank();
    doc.format = { ...doc.format, pageCount: 12, ...over };
    doc.style = { ...doc.style, name: 'Noir ink', presetId: 'noir' };
    return pickedLine(doc, { look: 'noir', ...startAsked({ caps }, doc, turnVoiceOf({ caps }, doc, { text }), text) });
  };
  it('claims only what it chose: never a length the person asked for, in words or on New comic', () => {
    expect(said('a lighthouse keeper finds a letter')).toBe('I picked 12 pages and Noir ink for you.');
    expect(said('make me a comic of about 15 pages', { pageCount: 15 })).toBe('I picked Noir ink for you.');
    expect(said('make me a comic of about 15 pages')).toBe('I picked Noir ink for you.');
    expect(said('a lighthouse keeper finds a letter\n\nFormat: 8-page comic.', { pageCount: 8 })).toBe('I picked Noir ink for you.');
  });
  it('a length this comic cannot have is said with why, never as what they asked for', () => {
    const small = { ...SIMPLE, maxPages: 12 };
    expect(said('Make a 15 page comic about a lost robot', {}, small)).toBe('You asked for 15 pages. Your comic can have up to 12, so it has 12. I picked Noir ink for you.');
    const doc = blank();
    doc.format = { ...doc.format, pageCount: 12 };
    expect(pickedLine(doc, { pages: 12, over: { text: '15 pages', limit: 12 } })).toBe('You asked for 15 pages. Your comic can have up to 12, so it has 12.');
    // They changed the length since: nothing old is said.
    doc.format = { ...doc.format, pageCount: 8, pageCountBy: 'person' };
    expect(pickedLine(doc, { pages: 12, over: { text: '15 pages', limit: 12 } })).toBe('8 pages, as you asked.');
  });
  it('a page number it could not read is never answered with “I picked 6 pages”', () => {
    expect(said('a robot reads 300 pages in one night', { pageCount: 6 })).toBe('I picked Noir ink for you.');
  });
  it('a picture book nobody named is said with the picks', () => {
    expect(said('a bedtime tale for my 4 year old about an owl', { kind: 'storybook', pageCount: 6 })).toBe('I picked a 6-page picture book and Noir ink for you.');
    expect(said('a picture book about an owl', { kind: 'storybook', pageCount: 6 })).toBe('I picked 6 pages and Noir ink for you.');
    expect(said('a tale for my 4 year old, 8 pages', { kind: 'storybook', pageCount: 8 })).toBe('I picked a picture book and Noir ink for you.');
  });
  it('with nothing picked it says what the book is, and “as you asked” only when it is', () => {
    const doc = blank();
    doc.format = { ...doc.format, pageCount: 8 };
    doc.style = { ...doc.style, name: 'Noir ink', presetId: 'noir' };
    expect(pickedLine(doc, { pages: 8 })).toBe('8 pages in Noir ink, as you asked.');
    expect(pickedLine(doc, { pages: 15 })).toBe('8 pages in Noir ink.');
  });
});

describe('simpleStartOf', () => {
  const tvOf = (caps: StudioCaps, doc: ComicDoc, text: string) => turnVoiceOf({ caps }, doc, { text });
  it('New comic’s Simple start (the hint) or the route’s young delegation is one; the voices off never are', () => {
    const doc = blank();
    const text = 'a dragon who makes pancakes';
    expect(simpleStartOf({ caps: SIMPLE, hint: { surface: 'phone', input: 'touch', viewing: 'chat', start: 'simple' } }, doc, tvOf(SIMPLE, doc, text), { text, images: [] })).toBe(true);
    expect(simpleStartOf({ caps: SIMPLE }, doc, tvOf(SIMPLE, doc, text), { text, images: [], asked: true })).toBe(true);
    expect(simpleStartOf({ caps: OFF, hint: { surface: 'phone', input: 'touch', viewing: 'chat', start: 'simple' } }, doc, tvOf(OFF, doc, text), { text, images: [] })).toBe(false);
  });

  it('a grown-up’s first ask is one when it brings a story; a question, a few words or an ask to see looks is answered as asked', () => {
    const doc = blank();
    const is = (text: string, over: Partial<ComicDoc> = {}, images: RefAsset[] = []) => simpleStartOf({ caps: SIMPLE }, { ...doc, ...over }, tvOf(SIMPLE, doc, text), { text, images });
    expect(is('A lighthouse keeper finds a letter from her younger self and has one night to answer it before the lamp goes out')).toBe(true);
    expect(is('make this into a comic', { source: { ...doc.source, script: 'INT. LIGHTHOUSE, NIGHT. Ada climbs the stairs with a lamp.' } })).toBe(true);
    expect(is('can you use this', {}, [drawing(1)])).toBe(true);
    expect(is('what can you do?')).toBe(false);
    expect(is('what if a whale learned to whistle?')).toBe(true);
    expect(is('can you make a comic about a whale who whistles?')).toBe(true);
    expect(is('hello there')).toBe(false);
    // The voices off: the first ask is what it always was.
    expect(simpleStartOf({ caps: OFF }, doc, tvOf(OFF, doc, 'x'), { text: 'A lighthouse keeper finds a letter from her younger self and has one night to answer it before the lamp goes out', images: [] })).toBe(false);
  });

  it('a young creator’s first ask with a story (or a drawing) is one; a "hi", a later ask or a planned comic is not', () => {
    const doc = blank();
    const tv = tvOf(YOUNG, doc, 'a dragon who makes pancakes');
    expect(simpleStartOf({ caps: YOUNG }, doc, tv, { text: 'a dragon who makes pancakes', images: [] })).toBe(true);
    expect(simpleStartOf({ caps: YOUNG }, doc, tv, { text: '', images: [drawing(1)] })).toBe(true);
    expect(simpleStartOf({ caps: YOUNG }, doc, tv, { text: 'hi', images: [] })).toBe(false);
    const later = blank();
    later.conversation = [{ id: 'm1', role: 'assistant', text: 'Hello!', at: T0 }];
    expect(simpleStartOf({ caps: YOUNG }, later, tv, { text: 'a dragon who makes pancakes', images: [] })).toBe(false);
    expect(simpleStartOf({ caps: YOUNG }, plannedDoc(), tv, { text: 'a dragon who makes pancakes', images: [], asked: true })).toBe(false);
  });

  it('the route sends "make me a comic" on a new comic here, in every voice; never with the voices off or beside a card that is up', () => {
    expect(simpleDelegationOf({ caps: YOUNG }, blank(), 'make me a comic')).toBe(true);
    expect(simpleDelegationOf({ caps: SIMPLE }, blank(), 'make me a comic')).toBe(true);
    expect(simpleDelegationOf({ caps: SIMPLE }, { ...blank(), workPlan: { id: 'wp', kind: 'book', status: 'proposed', steps: [], createdAt: T0 } }, 'make me a comic')).toBe(false);
    expect(simpleDelegationOf({ caps: YOUNG }, plannedDoc(), 'make me a comic')).toBe(false);
    // A comic that already went the draft way stays on it: handed back to the person, or its offer still waiting.
    expect(simpleDelegationOf({ caps: SIMPLE }, { ...blank(), directorDraft: { status: 'hands_on', idea: 'A kite.' } }, 'make me a comic')).toBe(false);
    const offer: ComicDoc['conversation'] = [{ id: 'm1', role: 'assistant', text: 'Draft it?', at: T0, cards: [{ type: 'draft_offer', id: 'do_1', idea: 'A kite.' }] }];
    expect(simpleDelegationOf({ caps: SIMPLE }, { ...blank(), conversation: offer }, 'make me a comic')).toBe(false);
    expect(simpleDelegationOf({ caps: { ...YOUNG, simple: false } }, blank(), 'make me a comic')).toBe(false);
  });
});

describe('simpleDefaultsFor', () => {
  it('a young creator’s idea gets the 4-page book shape and the best look the app has sample art for', () => {
    const doc = blank();
    const out = simpleDefaultsFor({ caps: YOUNG }, doc, turnVoiceOf({ caps: YOUNG }, doc, { text: 'x' }), 'a dragon who makes pancakes', []);
    expect(out.shape).toMatchObject({ pages: 4 });
    expect(out.presetId).toBeTruthy();
    expect(out.drawings).toBe(0);
    expect(out.ops.some((o) => o.op === 'format')).toBe(true);
    expect(out.ops.some((o) => o.op === 'style')).toBe(true);
    // Everything it writes is what a client may write back, so its Undo on the receipt applies.
    expect(sanitizePatchOps(doc, out.ops)).toHaveLength(out.ops.length);
  });

  it('drawings become the look and the hero (with the Picked card to change it), and no sample look is picked over them', () => {
    const doc = blank();
    const out = simpleDefaultsFor({ caps: YOUNG }, doc, turnVoiceOf({ caps: YOUNG }, doc, { text: 'x' }), 'my dragon', [drawing(1), drawing(2)]);
    expect(out.drawings).toBe(2);
    expect(out.presetId).toBeUndefined();
    expect(out.ops.filter((o) => o.op === 'ref_add' && o.owner.kind === 'style')).toHaveLength(2);
    expect(out.ops.filter((o) => o.op === 'ref_add' && o.owner.kind === 'character')).toHaveLength(2);
    expect(out.ops.some((o) => o.op === 'character' && o.patch.tier === 'lead')).toBe(true);
    expect(out.ops.some((o) => o.op === 'style')).toBe(false);
    expect(out.card).toMatchObject({ type: 'options', about: 'drawing', blocking: false });
  });

  it('never over a look or a format the person already chose', () => {
    const doc = blank();
    doc.style = { ...doc.style, status: 'drafted', presetId: 'ligne-claire', name: 'Ligne claire' };
    doc.format = { ...doc.format, pageCount: 10, kind: 'comic' };
    const out = simpleDefaultsFor({ caps: YOUNG }, doc, turnVoiceOf({ caps: YOUNG }, doc, { text: 'x' }), 'a dragon who makes pancakes', []);
    expect(out.ops.some((o) => o.op === 'style')).toBe(false);
  });
});

describe('a Simple start turn', () => {
  it('sets the book up on the receipt, hears SIMPLE START, and ends on the Book card even when the model forgets it', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({
      director: [
        call('update_brief', { premise: 'A small dragon learns to make pancakes for her friends.' }),
        call('upsert_character', { name: 'Bo', tier: 'lead', look: { summary: 'A small green dragon with an apron' } }, 1),
        { text: 'Bo the dragon and her pancakes: lovely.' }
      ]
    });
    const ctx = withHint(testContext(session, { llm, caps: YOUNG }), 'simple');
    await runDirectorTurn(ctx, { text: 'a dragon who makes pancakes', attachments: [] });
    await ctx.settled();
    const system = JSON.stringify(llm.calls.find((c) => c.role === 'director')?.messages ?? []);
    expect(system).toContain('SIMPLE START');
    expect(SIMPLE_START_RULE).toMatch(/SIMPLE START/);
    const reply = lastReply(session.doc);
    const cards = reply.cards || [];
    const book = cards.find((c): c is WorkPlanCard => c.type === 'work_plan');
    expect(book).toMatchObject({ kind: 'book' });
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(session.doc.workPlan!.steps.map((s) => s.label)).toEqual(['Write the story', 'Character pictures (1)', 'Draw 4 pages', 'Cover']);
    // The set-up is on the reply's receipt, each change with its Undo; no How long card and no recap card join the Book
    // card. It was one Director commit, labelled for what it is.
    const items = reply.receipt?.items ?? [];
    expect(items.find((i) => i.kind === 'format')).toMatchObject({ undoable: true });
    expect(items.find((i) => i.kind === 'look')).toMatchObject({ undoable: true });
    expect(ctx.events.some((e) => e.type === 'ops' && e.label === SIMPLE_SET_UP_LABEL)).toBe(true);
    expect(cards.some((c) => c.type === 'options' && c.question === LENGTH_CARD_TITLE)).toBe(false);
    expect(cards.some((c) => c.type === 'recap')).toBe(false);
    expect(session.doc.format.pageCount).toBe(4);
    expect(session.doc.style.presetId).toBeTruthy();
    // Nothing paid ran: Make it! is the one Approve.
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('the Director’s own propose_work_plan brings the Book card once, with the reply, never in the middle of the turn', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({
      director: [
        call('update_brief', { premise: 'A small dragon learns to make pancakes for her friends.' }),
        call('propose_work_plan', { kind: 'book' }, 1),
        { text: 'Here is your book.' }
      ]
    });
    const ctx = withHint(testContext(session, { llm, caps: SIMPLE }), 'simple');
    await runDirectorTurn(ctx, { text: 'a dragon who makes pancakes', attachments: [] });
    await ctx.settled();
    expect(bookCards(session.doc)).toHaveLength(1);
    expect(bookCards(session.doc)[0].kind).toBe('book');

    const grown = newSession(plannedDoc());
    const gctx = testContext(grown);
    const turn = createDirectorTurn({ userText: 'draw everything', drawIntent: 'explicit' });
    const tool = buildDirectorTools(gctx, turn).find((t) => t.spec.function.name === 'propose_work_plan')!;
    await tool.execute({});
    // The tool only asks for it: the plan, its card and the reply are one commit at the end of the turn.
    expect(turn.bookAsked).toBe(true);
    expect(grown.doc.workPlan).toBeUndefined();
  });

  it('a Simple start is offered the Book card without a draw word; other turns still need one', () => {
    const doc = blank({ premise: 'A dragon.' });
    expect(workPlanOffered(doc, { drawIntent: 'none', userText: 'a dragon', simpleStart: true })).toBe(true);
    expect(workPlanOffered(doc, { drawIntent: 'none', userText: 'a dragon' })).toBe(false);
  });

  it('a young creator’s drawing is the look and the hero before the model reads the comic, so the Book card draws the hero too', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({ director: [call('update_brief', { premise: 'My crayon dragon goes to the moon.' }), { text: 'Your dragon is off to the moon!' }] });
    const ctx = testContext(session, { llm, caps: YOUNG });
    await runDirectorTurn(ctx, { text: 'my dragon goes to the moon', attachments: [drawing(1)] });
    await ctx.settled();
    expect(session.doc.style.refs.map((r) => r.path)).toEqual([drawing(1).path]);
    const hero = session.doc.cast.find((c) => c.tier === 'lead')!;
    expect(hero.refs.map((r) => r.path)).toEqual([drawing(1).path]);
    const cards = lastReply(session.doc).cards || [];
    // One Picked card (the end-of-turn drawing pass finds nothing left to decide), then the Book card.
    expect(cards.filter((c) => c.type === 'options' && c.about === 'drawing')).toHaveLength(1);
    const book = bookCards(session.doc).at(-1)!;
    expect(book.kind).toBe('book');
    expect(session.doc.workPlan?.steps.find((s) => s.kind === 'sheets')?.count).toBe(1);
  });
});

describe('the Book card’s offer', () => {
  async function offerBook(ctx: TestContext): Promise<WorkPlan> {
    const out = await proposeWorkPlan(ctx, 'book', { origin: 'job' });
    if (!out.ok) throw new Error(out.reason);
    return out.plan;
  }

  it('is the book’s rows in book words; its character pictures row covers one more friend in its at-most', async () => {
    const ctx = testContext(newSession(captured()), { caps: SIMPLE });
    const plan = await offerBook(ctx);
    expect(plan.kind).toBe('book');
    expect(plan.steps.map((s) => s.label)).toEqual(['Write the story', 'Character pictures (2)', 'Draw 4 pages', 'Cover']);
    const sheets = plan.steps.find((s) => s.kind === 'sheets')!;
    expect(sheets.room).toBe(1);
    expect(sheets.maxUsd).toBeCloseTo((sheets.usd / 2) * 3, 3);
  });

  it('re-quotes after a free Length pick under the same plan and card; nothing changed is no commit', async () => {
    const session = newSession(captured(4));
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offerBook(ctx);
    const before = planTotalUsd(plan.steps);
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'user', label: 'Changed to 8 pages' });
    expect(await refreshOfferedBook(ctx)).toMatchObject({ changed: true, closed: false, wasUsd: before });
    const now = session.doc.workPlan!;
    expect(now).toMatchObject({ id: plan.id, cardId: plan.cardId, status: 'proposed', kind: 'book' });
    expect(now.steps.find((s) => s.kind === 'pages')).toMatchObject({ count: 8, label: 'Draw 8 pages' });
    // Rows keep their ids, so a ticked "Show me first" stays on its row.
    expect(now.steps.map((s) => s.id)).toEqual(plan.steps.map((s) => s.id));
    expect(planTotalUsd(now.steps)).toBeGreaterThan(before);
    expect(findWorkPlanCard(session.doc, plan.id)?.card.closed).toBeUndefined();
    const rev = session.doc.rev;
    expect(await refreshOfferedBook(ctx)).toEqual({ changed: false, closed: false });
    expect(session.doc.rev).toBe(rev);
  });

  it('Make it! with the old total re-gates on a fresh card (prices moved), and nothing is drawn', async () => {
    const session = newSession(captured(4));
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offerBook(ctx);
    const oldTotal = planTotalUsd(plan.steps);
    session.commit([{ op: 'format', patch: { pageCount: 8 } }], { origin: 'user' });
    await refreshOfferedBook(ctx);
    const started = await startAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: oldTotal }, { confirmed: true, origin: 'user' });
    await started.done;
    await ctx.settled();
    expect(started.outcome).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed', stop: { reason: 'price' } });
  });

  it('the first Make it! on a comic with nothing drawn logs the questions and taps it took (KID-5 counters), enums and counts only', async () => {
    const info = vi.spyOn(logger, 'info');
    const session = newSession(captured(4));
    const ctx = testContext(session, { caps: SIMPLE });
    const plan = await offerBook(ctx);
    const started = await startAction(ctx, { type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps), taps: 2 }, { confirmed: true, origin: 'user' });
    expect(started.outcome).toMatchObject({ status: 'done' });
    const counters = info.mock.calls.filter(([event]) => /^comic_simple_/.test(String(event)));
    const voice = voiceFor(ctx, session.doc);
    expect(counters).toEqual([
      ['comic_simple_questions', { voice, n: 0 }],
      ['comic_simple_taps', { voice, n: 2 }]
    ]);
    await started.done;
    await ctx.settled();
    // The voices off (COMIC_SIMPLE off): no counter at all.
    info.mockClear();
    const off = testContext(newSession(captured(4)), { caps: OFF });
    const offPlan = await offerBook(off);
    const offStarted = await startAction(off, { type: 'approve_work_plan', planId: offPlan.id, quotedUsd: planTotalUsd(offPlan.steps), taps: 2 }, { confirmed: true, origin: 'user' });
    expect(info.mock.calls.filter(([event]) => /^comic_simple_/.test(String(event)))).toEqual([]);
    await offStarted.done;
    await off.settled();
    info.mockRestore();
  });

  it('re-quotes nothing when no plan is offered or its price is still right', async () => {
    const ctx = testContext(newSession(plannedDoc()));
    await proposeWorkPlan(ctx, 'run', { origin: 'job' });
    expect(await refreshOfferedBook(ctx)).toEqual({ changed: false, closed: false });
    expect(await refreshOfferedBook(testContext(newSession(blank())))).toEqual({ changed: false, closed: false });
  });

  it('a book the payer cannot cover says which shorter book fits; none fits is an empty note; unknown says nothing', async () => {
    const ctx = testContext(newSession(captured(8)), { caps: SIMPLE });
    const plan = await offerBook(ctx);
    const total = planTotalUsd(plan.steps);
    const own = (leftUsd: number) => ({ known: true as const, payer: 'own_key' as const, provider: 'openrouter' as const, leftUsd, checkedAt: T0 });
    expect(shortBookOf(plan.steps, 8, own(total + 1))).toBeUndefined();
    expect(shortBookOf(plan.steps, 8, { known: false })).toBeUndefined();
    expect(shortBookOf(plan.steps, 8, own(scaledBookTotal(plan.steps, 8, 6) + 0.001))).toEqual({ fits: 6 });
    expect(shortBookOf(plan.steps, 8, own(scaledBookTotal(plan.steps, 8, 4) + 0.001))).toEqual({ fits: 4 });
    expect(shortBookOf(plan.steps, 8, own(0.0001))).toEqual({});
  });

  it('a governed person’s offer carries a share left, never dollars', async () => {
    const caps: StudioCaps = { ...YOUNG, usage: { governed: true, pctLeft: 80, exhausted: false, pctPerStandardPage: 1 } };
    const session = newSession(captured());
    const plan = await offerBook(testContext(session, { caps }));
    expect(plan.left).toEqual({ pct: expect.any(Number) });
    for (const m of session.doc.conversation) expect(m.text ?? '').not.toMatch(/\$|¢/);
  });
});

describe('"Never ask" for young creators', () => {
  it('is refused with its own words; a grown-up with their own key may still turn it on', () => {
    const doc = plannedDoc();
    doc.settings = { ...doc.settings, confirm: 'big' };
    expect(() => sanitizePatchOps(doc, [{ op: 'settings', patch: { confirm: 'never' } }], { caps: { ...YOUNG, byok: true } } as never)).toThrow(NEVER_ASK_YOUNG_TEXT);
    expect(sanitizePatchOps(doc, [{ op: 'settings', patch: { confirm: 'never' } }], { caps: { ...DEFAULT_CAPS, byok: true } } as never)).toHaveLength(1);
  });
});
