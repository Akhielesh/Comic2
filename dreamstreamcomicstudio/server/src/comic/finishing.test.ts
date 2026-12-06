// @vitest-environment node
// "While it draws" (fn-premiere): the run posts the free finishing card once, beside its live progress; the completion
// keeps it (Skip stamp and all); Skip only stamps; the Director's offer_finishing fills it through titleIdeas, with
// kids-length titles for young creators and young or simple voices. Fakes only: no paid call, synthetic docs.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, ComicDoc, FinishingCard, Gate } from '../../../shared/comic/doc.js';
import { voiceProfile, type Voice } from '../../../shared/comic/voice.js';
import { actionHandlerFor } from './actions/index.js';
import { findFinishingCard } from './actions/finishing.js';
import { collectTurnCard, finishingCardsOf, finishingOffered, hasFinishingCard, kidsFinishing, offerFinishingFor, offerFinishingTool, TITLE_ASK_RE } from './finishing.js';
import { JOB_TIMINGS, startAction } from './jobs.js';
import { fakeImages, newSession, plannedDoc, testContext } from './orchestrator.fakes.js';
import { createDirectorTurn, type DirectorTurn } from './tools.js';
import { timelineToolGroup } from './tools/timeline.js';

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.saveRetryMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const pageJobs = (hasAsset = false) => [{ target: { kind: 'page' as const, id: 'pg_1' }, prev: { hasAsset } }];
const openGate: Gate = { id: 'g1', action: { type: 'render_pages' }, title: 'Draw 3 pages', summary: '3 pages', estimateUsd: 0.12, imageCount: 3, model: 'Nano Banana', createdAt: 1, status: 'open', reason: 'first_render' };
const withCard = (doc: ComicDoc, card: Card): ComicDoc => ({ ...doc, conversation: [...doc.conversation, { id: 'm_fin', role: 'assistant', text: 'Drawing.', at: 5, cards: [card] }] });
const turnFor = (init: Partial<DirectorTurn> = {}, voice?: Voice, young = false): DirectorTurn =>
  createDirectorTurn({ ...init, ...(voice ? { voice: { voice, profile: voiceProfile(voice, 'desktop'), young } } : {}) });

describe('offerFinishingFor (the run’s own offer)', () => {
  it('a run that draws a never-drawn page gets one empty card', () => {
    const card = offerFinishingFor(plannedDoc(), pageJobs());
    expect(card).toEqual({ type: 'finishing', id: expect.stringMatching(/^card_/) });
  });
  it('never for a redraw, a sheet run, an open approval, a handmade or premiered book, or a second time', () => {
    const doc = plannedDoc();
    expect(offerFinishingFor(doc, pageJobs(true))).toBeNull();
    expect(offerFinishingFor(doc, [{ target: { kind: 'sheet', id: 'c_maya' }, prev: { hasAsset: false } }])).toBeNull();
    expect(offerFinishingFor({ ...doc, gate: openGate }, pageJobs())).toBeNull();
    expect(offerFinishingFor({ ...doc, gate: { ...openGate, status: 'approved' } }, pageJobs())).not.toBeNull();
    expect(offerFinishingFor({ ...doc, handmade: {} as ComicDoc['handmade'] }, pageJobs())).toBeNull();
    expect(offerFinishingFor({ ...doc, book: { ...doc.book!, premieredAt: 9 } }, pageJobs())).toBeNull();
    const offered = withCard(doc, { type: 'finishing', id: 'card_old', skipped: true });
    expect(hasFinishingCard(offered)).toBe(true);
    expect(offerFinishingFor(offered, pageJobs())).toBeNull();
  });
});

describe('collectTurnCard', () => {
  it('a turn holds one finishing card: a second fills the first one’s gaps', () => {
    const turn = turnFor();
    collectTurnCard(turn, { type: 'renders', id: 'r1', targets: [], label: 'Drawing' });
    collectTurnCard(turn, { type: 'finishing', id: 'f1', titles: ['Kite Day'] });
    collectTurnCard(turn, { type: 'finishing', id: 'f2', titles: ['Other'], blurb: 'A kite and a storm.' });
    expect(turn.cards.map((c) => c.id)).toEqual(['r1', 'f1']);
    expect(turn.cards[1]).toEqual({ type: 'finishing', id: 'f1', titles: ['Kite Day'], blurb: 'A kite and a storm.' });
  });
});

describe('the run posts the card with its progress, and its completion keeps it', () => {
  it('one card beside the live progress; Skip while it draws survives the completion rewrite; the next run offers none', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const images = fakeImages(async () => {
      await held;
      return undefined;
    });
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { images });
    const started = await startAction(ctx, { type: 'render_pages' }, { confirmed: true });
    const progress = session.doc.conversation.find((m) => m.cards?.some((c) => c.type === 'renders'))!;
    const [card] = finishingCardsOf(progress);
    expect(progress.cards!.map((c) => c.type)).toEqual(['renders', 'finishing']);
    expect(card).toEqual({ type: 'finishing', id: expect.any(String) });

    const skip = actionHandlerFor('skip_finishing')!;
    expect(skip.spend).toBe(false);
    const out = await skip.run(ctx, { type: 'skip_finishing', cardId: card.id }, { confirmed: true });
    expect(out.outcome.status).toBe('done');
    expect(findFinishingCard(session, card.id)!.card.skipped).toBe(true);

    release();
    await started.done;
    const after = session.doc.conversation.find((m) => m.id === progress.id)!;
    expect(finishingCardsOf(after)).toEqual([{ ...card, skipped: true }]);
    // Skip again: already done, nothing changes; an unknown card is blocked; a malformed id is refused.
    expect((await skip.run(ctx, { type: 'skip_finishing', cardId: card.id }, { confirmed: true })).outcome.message).toMatch(/already skipped/);
    expect((await skip.run(ctx, { type: 'skip_finishing', cardId: 'card_gone' }, { confirmed: true })).outcome.status).toBe('blocked');
    await expect(skip.run(ctx, { type: 'skip_finishing', cardId: '' }, { confirmed: true })).rejects.toThrow(/could not be read/);

    // A redraw run later never offers again (and the conversation already holds one).
    const again = await startAction(ctx, { type: 'render_pages', pageIds: ['pg_1'] }, { confirmed: true });
    await again.done;
    expect(session.doc.conversation.flatMap((m) => finishingCardsOf(m))).toHaveLength(1);
  });

  it('a Director turn hosts the card in its own message, after the progress card', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    const turn = turnFor({ drawIntent: 'explicit', userText: 'draw it' });
    const started = await startAction(ctx, { type: 'render_pages' }, { confirmed: true, collectCard: (c) => collectTurnCard(turn, c), origin: 'director' });
    await started.done;
    expect(turn.cards.map((c) => c.type)).toEqual(['renders', 'finishing']);
  });
});

describe('offer_finishing (the Director’s title ideas)', () => {
  it('is offered on a turn that draws before any card, or when the person asks for title ideas; never on a gate', () => {
    const doc = plannedDoc();
    expect(finishingOffered(doc, turnFor({ drawIntent: 'explicit' }))).toBe(true);
    expect(finishingOffered(doc, turnFor({ userText: 'make the caption bigger' }))).toBe(false);
    for (const ask of ['Give me title ideas', 'what should I call it?', 'any ideas for a title', 'help me pick a title', 'a name for my comic']) {
      expect(TITLE_ASK_RE.test(ask), ask).toBe(true);
      expect(finishingOffered(withCard(doc, { type: 'finishing', id: 'f0' }), turnFor({ userText: ask })), ask).toBe(true);
    }
    expect(finishingOffered(withCard(doc, { type: 'finishing', id: 'f0' }), turnFor({ drawIntent: 'explicit' }))).toBe(false);
    expect(finishingOffered({ ...doc, gate: openGate }, turnFor({ userText: 'Give me title ideas' }))).toBe(false);
    expect(finishingOffered({ ...doc, pages: [] }, turnFor({ drawIntent: 'explicit' }))).toBe(false);
  });

  it('sits in the timeline group with an activity label', () => {
    const ctx = testContext(newSession(plannedDoc()));
    const names = (t: DirectorTurn) => timelineToolGroup.tools(ctx, t).map((x) => x.spec.function.name);
    expect(names(turnFor({ userText: 'Give me title ideas' }))).toContain('offer_finishing');
    expect(names(turnFor({ userText: 'move page 2 first' }))).not.toContain('offer_finishing');
    expect(timelineToolGroup.activity?.offer_finishing).toEqual(expect.any(String));
  });

  it('fills this turn’s card through titleIdeas (never the current title, at most three), or posts one', async () => {
    const ctx = testContext(newSession(plannedDoc()));
    const turn = turnFor({ userText: 'Give me title ideas' });
    const tool = offerFinishingTool(ctx, turn);
    const text = await tool.execute({ titles: ['Spice Run', 'The Recipe Thief', 'Market Dash', 'Saffron Sprint', 'One Too Many'], blurb: '  Maya has one hour and a stolen recipe.  ' });
    expect(text).toMatch(/^On the card: “The Recipe Thief”, “Market Dash”, “Saffron Sprint”/);
    expect(text).not.toMatch(/Library|\$/);
    expect(turn.cards).toEqual([{ type: 'finishing', id: expect.any(String), titles: ['The Recipe Thief', 'Market Dash', 'Saffron Sprint'], blurb: 'Maya has one hour and a stolen recipe.' }]);
    // A run's own card in the same turn gets the ideas instead of a second card.
    const drawing = turnFor({ drawIntent: 'explicit' });
    drawing.cards.push({ type: 'finishing', id: 'f_run' });
    await offerFinishingTool(ctx, drawing).execute({ titles: ['Market Dash'] });
    expect(drawing.cards).toEqual([{ type: 'finishing', id: 'f_run', titles: ['Market Dash'] }]);
    expect(await tool.execute({ titles: ['Spice Run'] })).toMatch(/^Error: Give 1–3 title ideas/);
  });

  it('young creators and young or simple voices get ideas of at most four words', async () => {
    const ctx = testContext(newSession(plannedDoc()));
    expect(kidsFinishing(turnFor({}, 'young', true))).toBe(true);
    expect(kidsFinishing(turnFor({}, 'simple'))).toBe(true);
    expect(kidsFinishing(turnFor({}, 'balanced', true))).toBe(true);
    expect(kidsFinishing(turnFor({}, 'balanced'))).toBe(false);
    const turn = turnFor({ userText: 'Give me title ideas' }, 'young', true);
    const tool = offerFinishingTool(ctx, turn);
    expect(tool.spec.function.description).toMatch(/at most 4 words/);
    await tool.execute({ titles: ['The Day Maya Ran Very Fast', 'Maya Runs', 'Spicy Race'] });
    expect((turn.cards[0] as FinishingCard).titles).toEqual(['Maya Runs', 'Spicy Race']);
  });

  it('refuses on an open approval or a premiered book', async () => {
    const gated = testContext(newSession({ ...plannedDoc(), gate: openGate }));
    expect(await offerFinishingTool(gated, turnFor()).execute({ titles: ['Market Dash'] })).toMatch(/^Not offered: an approval card is open/);
    const doc = plannedDoc();
    const premiered = testContext(newSession({ ...doc, book: { ...doc.book!, premieredAt: 3 } }));
    expect(await offerFinishingTool(premiered, turnFor()).execute({ titles: ['Market Dash'] })).toMatch(/^Not offered/);
  });

  it('waits for Approve on a plan of work: never beside an offered plan, in its own turn or a later one', async () => {
    const doc = plannedDoc();
    const proposed: ComicDoc = { ...doc, workPlan: { id: 'wp_1', kind: 'run', status: 'proposed', steps: [], createdAt: 1 } };
    expect(finishingOffered(proposed, turnFor({ drawIntent: 'explicit' }))).toBe(false);
    expect(finishingOffered(proposed, turnFor({ userText: 'Give me title ideas' }))).toBe(false);
    // Once the plan runs, its first pages draw: the card is offered again.
    expect(finishingOffered({ ...proposed, workPlan: { ...proposed.workPlan!, status: 'running' } }, turnFor({ drawIntent: 'explicit' }))).toBe(true);
    // The same turn that offered the plan (propose_work_plan marks the turn gated) posts no card either.
    const ctx = testContext(newSession(doc));
    const turn = turnFor({ drawIntent: 'explicit', userText: 'make the whole comic' });
    turn.gated = true;
    expect(await offerFinishingTool(ctx, turn).execute({ titles: ['Market Dash'] })).toMatch(/^Not offered yet: it waits for Approve/);
    expect(turn.cards).toEqual([]);
    const later = testContext(newSession(proposed));
    expect(await offerFinishingTool(later, turnFor({ userText: 'Give me title ideas' })).execute({ titles: ['Market Dash'] })).toMatch(/^Not offered yet/);
  });
});
