// @vitest-environment node
// The end of a Director turn (docs/features/comic-studio-v4.md § One calm reply): the cards a reply keeps, the chips
// that stand in for the rest, and its words beside an Approve. Invented comics, scripted replies, no network, $0.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { createEmptyDoc, type Card, type ComicDoc, type Msg, type NextStep, type RefAsset, type WorkPlan } from '../../../shared/comic/doc.js';
import type { Receipt } from '../../../shared/comic/receipt.js';
import { costFormatter, costFormatterFor } from './costText.js';
import { runDirectorTurn } from './director.js';
import { JOB_TIMINGS } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep, type TestContext } from './orchestrator.fakes.js';
import { approvalPrices, shapeTurn, withoutApprovalPrice, withQuietSteps } from './replyEnd.js';

const T0 = 1_700_000_000_000;
const SIMPLE: StudioCaps = { ...DEFAULT_CAPS, simple: true };
const GOVERNED: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 50, exhausted: false, pctPerStandardPage: 1 } };
const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });
const lastReply = (doc: ComicDoc): Msg => [...doc.conversation].reverse().find((m) => m.role === 'assistant')!;
const cardTypes = (doc: ComicDoc) => (lastReply(doc).cards ?? []).map((c) => c.type);

const bookPlan = (over: Partial<WorkPlan> = {}): WorkPlan => ({
  id: 'wp1', kind: 'book', status: 'proposed', createdAt: T0,
  steps: [{ id: 's1', kind: 'pages', label: 'Draw 2 pages', status: 'pending', count: 2, usd: 0.98 }] as unknown as WorkPlan['steps'], ...over
});
const withBook = (over: Partial<WorkPlan> = {}): ComicDoc => ({ ...createEmptyDoc('p1', 'Night Ferry', T0), workPlan: bookPlan(over) });
const bookCard: Card = { type: 'work_plan', id: 'k_book', planId: 'wp1', kind: 'book', steps: [] } as unknown as Card;
const view = (doc: ComicDoc, over: Partial<Parameters<typeof shapeTurn>[1]> = {}) => ({ doc, text: '', ...over });

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('shapeTurn', () => {
  it('an offered book whose card is further up leaves one quiet chip; with its card here, none', () => {
    const doc = withBook();
    const out = shapeTurn([], view(doc));
    expect(out.cards).toEqual([]);
    expect(out.steps).toEqual([{ label: 'See your book', client: { type: 'show_book' } }]);
    expect(shapeTurn([bookCard], view(doc)).steps).toEqual([]);
    // Approved, stopped or handmade: nothing waits, so nothing points at it.
    expect(shapeTurn([], view(withBook({ status: 'running' }))).steps).toEqual([]);
    expect(shapeTurn([], view({ ...doc, handmade: { on: true } } as unknown as ComicDoc)).steps).toEqual([]);
  });

  it('an Approve replaced in the same turn is left out; one that was answered long ago is not brought back', () => {
    const doc = withBook();
    const old = { ...bookCard, id: 'k_old', planId: 'wp0', closed: 'replaced' } as unknown as Card;
    expect(shapeTurn([old, bookCard], view(doc)).cards.map((c) => c.id)).toEqual(['k_book']);
  });

  it('a view that is left out leaves its chip, and only when no question or Approve is open', () => {
    const doc = createEmptyDoc('p2', 'Night Ferry', T0);
    const ideas = { type: 'ideas', id: 'k_i', title: 'What I would change', ideas: [] } as unknown as Card;
    expect(shapeTurn([ideas], view(doc)).steps.map((s) => s.label)).toEqual(['What would you change?']);
    const question = { type: 'options', id: 'k_q', question: 'Which port?', choices: [{ id: 'a', label: 'North' }] } as unknown as Card;
    expect(shapeTurn([ideas, question], view(doc))).toMatchObject({ steps: [], cards: [{ id: 'k_q' }] });
  });

  it('a change whose card is left out keeps its Undo on the receipt; without one the card stays', () => {
    const doc = createEmptyDoc('p3', 'Night Ferry', T0);
    const layout = { type: 'layout_change', id: 'k_l', pageId: 'pg1' } as unknown as Card;
    const receipt = { items: [{ id: 'r1', kind: 'layout', label: 'Page 1', undoable: true }] } as unknown as Receipt;
    expect(shapeTurn([layout], view(doc)).cards).toHaveLength(1);
    expect(shapeTurn([layout], view(doc, { receipt })).cards).toEqual([]);
  });
});

describe('withQuietSteps', () => {
  const step = (label: string): NextStep => ({ label, say: label });
  it('the main step leads, the quiet one is second, and no chip is said twice', () => {
    expect(withQuietSteps([step('Draw the pages'), step('Make the cover')], [step('See your book')]).map((s) => s.label)).toEqual(['Draw the pages', 'See your book', 'Make the cover']);
    expect(withQuietSteps([], [step('See your book'), step('see your book')]).map((s) => s.label)).toEqual(['See your book']);
    expect(withQuietSteps([step('See your book')], [step('See your book')])).toHaveLength(1);
  });
});

describe('the price is on the card, once', () => {
  const doc = withBook();
  it('takes out the sentence that says the Approve’s price, in dollars or in a share of usage', () => {
    const dollars = approvalPrices([bookCard], doc, costFormatter());
    expect(dollars).toEqual(['$0.98']);
    expect(withoutApprovalPrice('The ferry leaves at midnight. It costs about $0.98 to draw. Ada waits.', dollars)).toBe('The ferry leaves at midnight. Ada waits.');
    const share = approvalPrices([bookCard], doc, costFormatterFor({ caps: GOVERNED }));
    expect(share.some((p) => /% of your usage$/.test(p))).toBe(true);
    for (const price of share.filter((p) => !p.startsWith('$'))) {
      expect(withoutApprovalPrice(`The ferry leaves at midnight. It takes about ${price}.`, share)).toBe('The ferry leaves at midnight.');
    }
  });

  it('works in another language, and leaves other amounts, questions and a lone sentence alone', () => {
    const prices = ['$0.98'];
    expect(withoutApprovalPrice('El ferry sale a medianoche. Dibujarlo cuesta $0.98.', prices)).toBe('El ferry sale a medianoche.');
    expect(withoutApprovalPrice('A ticket costs $10.98. The cover would be $0.12.', prices)).toBe('A ticket costs $10.98. The cover would be $0.12.');
    expect(withoutApprovalPrice('Ready. Shall I spend $0.98?', prices)).toBe('Ready. Shall I spend $0.98?');
    expect(withoutApprovalPrice('That is $0.98.', prices)).toBe('That is $0.98.');
    expect(withoutApprovalPrice('It costs $0.98.', [])).toBe('It costs $0.98.');
  });

  it('no Approve open: no price is taken out', () => {
    expect(approvalPrices([bookCard], withBook({ status: 'running' }), costFormatter())).toEqual([]);
  });
});

describe('a whole turn', () => {
  const run = async (doc: ComicDoc, text: string, steps: ScriptStep[], caps: StudioCaps = SIMPLE, hint?: TestContext['hint'], attachments: RefAsset[] = []) => {
    const session = newSession(doc);
    const ctx = testContext(session, { llm: scriptedLlm({ director: steps }), caps });
    if (hint) ctx.hint = hint;
    await runDirectorTurn(ctx, { text, attachments });
    await ctx.settled();
    return session;
  };
  const simpleStart: TestContext['hint'] = { surface: 'phone', input: 'touch', viewing: 'chat', start: 'simple' };
  const premise = call('update_brief', { premise: 'A night ferry carries lost umbrellas home.' });

  it('a reply that asks a question carries no Book card and no chips: the question is the one thing to answer', async () => {
    const photo = { path: 'refs/inbox/photo-1.webp', caption: 'a person on a pier', photo: true, addedBy: 'user' } as RefAsset;
    const cast = call('upsert_character', { name: 'Ada', tier: 'lead', look: { summary: 'A ferry captain in a yellow coat' } }, 1);
    const session = await run(createEmptyDoc('q1', 'Untitled comic', T0), 'a ferry for lost umbrellas', [premise, cast, { text: 'The umbrellas ride home at night.' }], SIMPLE, simpleStart, [photo]);
    expect(cardTypes(session.doc)).toEqual(['options']);
    expect(lastReply(session.doc).nextSteps ?? []).toEqual([]);
    expect(session.doc.workPlan).toBeFalsy();
  });

  it('the Book card stays where it is when a reply changed nothing it shows, with one quiet chip to it', async () => {
    const session = await run(createEmptyDoc('b1', 'Untitled comic', T0), 'a ferry for lost umbrellas', [premise, { text: 'The umbrellas ride home at night.' }], SIMPLE, simpleStart);
    expect(cardTypes(session.doc)).toContain('work_plan');
    const ctx = testContext(session, { llm: scriptedLlm({ director: [{ text: 'It is a gentle story, good for bedtime.' }] }), caps: SIMPLE });
    await runDirectorTurn(ctx, { text: 'is it too scary for bedtime?', attachments: [] });
    await ctx.settled();
    expect(cardTypes(session.doc)).toEqual([]);
    expect(lastReply(session.doc).nextSteps?.filter((s) => s.client?.type === 'show_book')).toHaveLength(1);
    expect(session.doc.conversation.flatMap((m) => m.cards ?? []).filter((c) => c.type === 'work_plan')).toHaveLength(1);
  });

  it('an ask for the Director’s view gets the ideas card; nobody else does', async () => {
    const asked = await run(plannedDoc(), 'What would you change?', [{ text: 'Two things stand out.' }]);
    expect(cardTypes(asked.doc)).toEqual(['ideas']);
    const other = await run(plannedDoc(), 'I like page 1', [{ text: 'Glad to hear it.' }]);
    expect(cardTypes(other.doc)).not.toContain('ideas');
  });

  it('a sentence the reply says twice is said once', async () => {
    const session = await run(plannedDoc(), 'I like page 1', [{ text: 'Page 1 opens on the harbor. Glad you like it. Page 1 opens on the harbor.' }]);
    expect(lastReply(session.doc).text).toBe('Page 1 opens on the harbor. Glad you like it.');
  });

  it('a silent turn that changed things says what changed from its receipt, never “Done”', async () => {
    const session = await run(plannedDoc(), 'call it Harbor Lights', [call('update_brief', { title: 'Harbor Lights' }), { text: '' }]);
    const reply = lastReply(session.doc);
    expect(reply.text).toContain('Harbor Lights');
    expect(reply.text).not.toMatch(/^Done/);
    expect(reply.receipt?.items.length).toBeGreaterThan(0);
  });
});
