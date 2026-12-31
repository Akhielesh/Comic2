// @vitest-environment node
// The book a turn sets up (KID-3, docs/features/simple-creation.md § The right book): once, at the end of a turn about
// the comic, free, never over a format the person (or the Director) chose. Also the page_count gap a kids book never
// raises, a young creator's 12-page clamp in set_format, and the Director draft taking the same shape. Synthetic
// ideas, scripted model replies and fake images only: no network, $0.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { shapeLettering } from '../../../shared/comic/bookShape.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { DEFAULT_FORMAT, createEmptyDoc, readAloudOf, type Card, type ComicDoc, type WorkPlanCard } from '../../../shared/comic/doc.js';
import { inverseOps } from '../../../shared/comic/undo.js';
import { LENGTH_CARD_TITLE, lengthCard, lengthOffered, setUpBook } from './bookShapeTurn.js';
import { runDirectorTurn } from './director.js';
import { draftShapeOf } from './directorDraft.js';
import { JOB_TIMINGS, sanitizePatchOps } from './jobs.js';
import { newSession, opsOf, scriptedLlm, testContext, type ScriptStep } from './orchestrator.fakes.js';
import { materialGaps } from './replies.js';
import { turnVoiceOf } from './voice.js';

const T0 = 1_700_000_000_000;
const blank = (brief: Partial<ComicDoc['brief']> = {}, format: Partial<ComicDoc['format']> = {}): ComicDoc => {
  const d = createEmptyDoc('book_turn', 'Untitled comic', T0);
  d.brief = { ...d.brief, ...brief };
  d.format = { ...d.format, ...format };
  return d;
};
const YOUNG: StudioCaps = { ...DEFAULT_CAPS, simple: true, youngCreator: true };

/** setUpBook as director.ts calls it: the commit runs inside `record`. */
const setUp = (doc: ComicDoc, text: string, caps: StudioCaps = DEFAULT_CAPS, cards: Card[] = []) => {
  const session = newSession(doc);
  const ctx = testContext(session, { caps });
  const tv = turnVoiceOf(ctx, session.doc, { text });
  let recorded = 0;
  const book = setUpBook(ctx, tv, text, cards, (commit) => {
    recorded += 1;
    commit();
  });
  const labels = ctx.events.flatMap((e) => (e.type === 'ops' && e.label ? [e.label] : []));
  return { book, doc: session.doc, recorded, labels };
};

const call = (name: string, args: unknown, i = 0): ScriptStep => ({ text: '', toolCalls: [{ id: `t${i}`, name, arguments: JSON.stringify(args) }] });

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  JOB_TIMINGS.turnLockWaitMs = 20;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('setUpBook', () => {
  it('a parent’s bedtime story becomes a 4-page picture book, in one recorded step, with the Picked length card', () => {
    const { book, doc, recorded, labels } = setUp(blank({ premise: 'A sleepy owl looks for the moon.' }), 'a bedtime story for my 5-year-old about an owl');
    expect(recorded).toBe(1);
    expect(doc.format).toMatchObject({ kind: 'storybook', pageAspect: '3:4', pageCount: 4 });
    expect(doc.letterStyle?.presetId).toBe(shapeLettering('kids'));
    // Read to me is on by the picture book's own kind: nothing is pinned on the comic.
    expect(doc.reader.readAloud).toBeUndefined();
    expect(readAloudOf(doc)).toBe(true);
    expect(doc.brief.audience).toBe('Little kids');
    expect(book!.clause).toContain('4-page picture book');
    expect(book!.card).toMatchObject({ type: 'options', about: 'pages', question: LENGTH_CARD_TITLE, blocking: false, picked: 'len-4' });
    // One commit: the whole set-up is one Undo on the receipt, labelled for what it is.
    expect(labels).toEqual(['Set up a picture book']);
  });

  it('a comic for kids about robots stays a comic of 6 pages: only the kids lettering and the audience change', () => {
    const { book, doc } = setUp(blank({ premise: 'Two robots build a treehouse.' }), 'A comic for kids about robots');
    expect(doc.format).toMatchObject({ kind: 'comic', pageCount: DEFAULT_FORMAT.pageCount, pageAspect: DEFAULT_FORMAT.pageAspect });
    expect(doc.letterStyle?.presetId).toBe(shapeLettering('kids'));
    expect(doc.reader.readAloud).toBeUndefined();
    expect(book!.clause).toContain('6-page comic');
    expect(book!.card).toMatchObject({ picked: 'len-6' });
  });

  it('applies once: a comic already set up, or one that offered a length before, gets nothing', () => {
    const first = setUp(blank({ premise: 'An owl.' }), 'a bedtime story for my 3-year-old');
    expect(first.book).not.toBeNull();
    const again = setUp(first.doc, 'a bedtime story for my 3-year-old');
    expect(again.book).toBeNull();
    expect(again.recorded).toBe(0);
    // Undo put the format back, but the length was offered already: the person has seen it, so it never repeats.
    const undone = blank({ premise: 'An owl.' });
    undone.conversation = [{ id: 'm1', role: 'assistant', text: 'Done.', at: T0, cards: [lengthCard({ lengths: [4, 6, 8], pages: 4 }, 4)] }];
    expect(lengthOffered(undone)).toBe(true);
    expect(setUp(undone, 'a bedtime story for my 3-year-old').book).toBeNull();
    // A length card in this very turn counts too.
    expect(setUp(blank({ premise: 'An owl.' }), 'a bedtime story for my 3-year-old', DEFAULT_CAPS, [lengthCard({ lengths: [4, 6, 8], pages: 4 }, 4)]).book).toBeNull();
  });

  it('writes only what a client may write back: Undo and Redo on its receipt pass the patch sanitizer', () => {
    const before = blank({ premise: 'A sleepy owl looks for the moon.' });
    const session = newSession(before);
    const ctx = testContext(session);
    const text = 'a bedtime story for my 5-year-old about an owl';
    setUpBook(ctx, turnVoiceOf(ctx, session.doc, { text }), text, [], (commit) => commit());
    const ops = opsOf(ctx.events);
    expect(ops.map((o) => o.op)).toEqual(['format', 'letter_style', 'brief']);
    const sctx = { userId: 'user-1', caps: DEFAULT_CAPS, rating: 'PG-13' as const, now: T0 };
    // Undo is the inverse batch; Redo sends the set-up's own ops again. A Pro look in either would be refused.
    expect(() => sanitizePatchOps(session.doc, inverseOps(before, ops), sctx)).not.toThrow();
    const redo = sanitizePatchOps(before, ops, sctx) as typeof ops;
    expect(redo.find((o) => o.op === 'letter_style')).toMatchObject({ patch: { presetId: shapeLettering('kids') } });
  });

  it('a grown-up story about a child is not a kids book: no set-up, no length card', () => {
    for (const text of ['A horror comic about a 7-year-old girl haunted by her twin', 'A thriller where a mother searches for her missing 6-year-old son']) {
      const { book, doc } = setUp(blank({ premise: text }), text);
      expect(book, text).toBeNull();
      expect(doc.format, text).toEqual(DEFAULT_FORMAT);
    }
  });

  it('never overrides a format the person chose, a plan, or a handmade book', () => {
    expect(setUp(blank({ premise: 'An owl.' }, { pageCount: 10 }), 'a bedtime story for my 3-year-old').book).toBeNull();
    expect(setUp(blank({ premise: 'An owl.' }, { kind: 'manga' }), 'a bedtime story for my 3-year-old').book).toBeNull();
    const planned = blank({ premise: 'An owl.' });
    planned.planStatus = 'planned' as ComicDoc['planStatus'];
    expect(setUp(planned, 'a bedtime story for my 3-year-old').book).toBeNull();
    const handmade = blank({ premise: 'An owl.' });
    handmade.handmade = { status: 'draft' } as unknown as ComicDoc['handmade'];
    expect(setUp(handmade, 'a bedtime story for my 3-year-old').book).toBeNull();
  });

  it('grown-ups keep today’s defaults', () => {
    const { book, doc } = setUp(blank({ premise: 'A jazz club in 1959.' }), 'a noir thriller about a jazz club');
    expect(book).toBeNull();
    expect(doc.format).toEqual(DEFAULT_FORMAT);
  });

  it('a young creator: a "hi" sets nothing up; an idea gets a 4-page storybook; 100 pages is clamped to 12 with one line', () => {
    expect(setUp(blank(), 'hi', YOUNG).book).toBeNull();
    const idea = setUp(blank({ premise: 'A dragon who is scared of the dark.' }), 'a dragon who is scared of the dark', YOUNG);
    expect(idea.doc.format).toMatchObject({ kind: 'storybook', pageCount: 4 });
    expect(idea.doc.brief.audience).toBe('Kids');
    const big = setUp(blank({ premise: 'My cat goes to space.' }), 'I want 100 pages about my cat', YOUNG);
    expect(big.doc.format.pageCount).toBe(12);
    expect(big.book!.clause).toMatch(/100 pages/);
    expect(big.book!.clause).toMatch(/12 pages/);
    // The comic's own 12 joins the tiles, checked.
    expect(big.book!.card).toMatchObject({ picked: 'len-12' });
  });
});

describe('the end of a Director turn', () => {
  it('sets the kids book up once, ends the reply with one clause and adds the Picked length card', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({ director: [call('update_brief', { premise: 'Two robots build a treehouse.' }), { text: 'Robots and a treehouse: a great pair.' }] });
    const ctx = testContext(session, { llm });
    await runDirectorTurn(ctx, { text: 'A comic for kids about robots', attachments: [] });
    await ctx.settled();
    const reply = [...session.doc.conversation].reverse().find((m) => m.role === 'assistant')!;
    expect(reply.text.startsWith('Robots and a treehouse: a great pair.')).toBe(true);
    expect(reply.text).toContain('6-page comic');
    expect((reply.cards || []).filter((c) => c.type === 'options' && c.about === 'pages')).toHaveLength(1);
    expect(session.doc.format.kind).toBe('comic');
    expect(session.doc.letterStyle?.presetId).toBe(shapeLettering('kids'));
    // The BOOK line told the Director the studio sets it up: it never asked about length.
    const system = JSON.stringify(llm.calls.find((c) => c.role === 'director')?.messages ?? []);
    expect(system).toContain('BOOK: 6-page comic for kids; the studio sets it up free');
  });

  it('sets the book up before a plan of work in the same turn, so the card prices the book the reply names', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({
      director: [call('update_brief', { premise: 'A sleepy owl looks for the moon.' }), call('propose_work_plan', {}, 1), { text: 'Here is the plan.' }]
    });
    const ctx = testContext(session, { llm });
    await runDirectorTurn(ctx, { text: 'draw a bedtime story for my 5-year-old about a sleepy owl', attachments: [] });
    await ctx.settled();
    expect(session.doc.format).toMatchObject({ kind: 'storybook', pageCount: 4 });
    const reply = [...session.doc.conversation].reverse().find((m) => m.role === 'assistant')!;
    const plan = (reply.cards || []).find((c): c is WorkPlanCard => c.type === 'work_plan');
    expect(plan).toBeDefined();
    // The plan's write and draw steps are the book's 4 pages, as the reply's clause says, so Approve does not bounce.
    expect(plan!.steps.find((st) => st.kind === 'plan')?.count).toBe(4);
    expect(plan!.steps.find((st) => st.kind === 'pages')?.count).toBe(4);
    expect(reply.text).toContain('4-page picture book');
    // One place to change the length: the Book card's own row, so no Picked length card beside it.
    expect((reply.cards || []).filter((c) => c.type === 'options' && c.about === 'pages')).toHaveLength(0);
  });

  it('never overrides a format the Director changed in the same turn', async () => {
    const session = newSession(blank());
    const llm = scriptedLlm({
      director: [call('update_brief', { premise: 'A ninja cat.' }), call('set_format', { kind: 'manga', pageCount: 8 }, 1), { text: 'A ninja cat manga it is.' }]
    });
    const ctx = testContext(session, { llm });
    await runDirectorTurn(ctx, { text: 'A manga for kids about a ninja cat', attachments: [] });
    await ctx.settled();
    expect(session.doc.format).toMatchObject({ kind: 'manga', pageCount: 8 });
    const reply = [...session.doc.conversation].reverse().find((m) => m.role === 'assistant')!;
    expect(reply.text).toContain('A ninja cat manga it is.');
    expect(reply.text).not.toMatch(/another length|tap a length|picture book|6-page comic/i);
    expect((reply.cards || []).some((c) => c.type === 'options' && c.about === 'pages')).toBe(false);
  });

  it('a young creator’s set_format above 8 pages is clamped to 12 and the Director is told to say so', async () => {
    const session = newSession(blank({ premise: 'My cat goes to space.' }));
    const llm = scriptedLlm({ director: [call('set_format', { pageCount: 100 }), { text: 'Zoom! Your cat is off to space.' }] });
    const ctx = testContext(session, { llm, caps: YOUNG });
    await runDirectorTurn(ctx, { text: 'make it 100 pages', attachments: [] });
    await ctx.settled();
    expect(session.doc.format.pageCount).toBe(12);
    const second = llm.calls.filter((c) => c.role === 'director')[1];
    expect(JSON.stringify(second?.messages ?? [])).toMatch(/Say it in one line: \\"[^"]*100 pages[^"]*12 pages|Say it in one line: \\"[^"]*12 pages[^"]*100/);
  });
});

describe('materialGaps: a kids book never asks its length', () => {
  const story = blank({ premise: 'An owl looks for the moon.' });
  it('no page_count for a kids audience in the brief or the words; grown-ups still get it', () => {
    expect(materialGaps(story, 'a bedtime story for my 4 year old')).not.toContain('page_count');
    expect(materialGaps(blank({ premise: 'An owl.', audience: 'kids 6-9' }), 'add a fox')).not.toContain('page_count');
    expect(materialGaps(story, 'a moody thriller')).toContain('page_count');
  });
});

describe('a Director draft takes the same shape as its quote', () => {
  it('reads the shape from the idea, never with the Library’s format line', () => {
    const session = newSession(blank());
    const ctx = testContext(session);
    expect(draftShapeOf(ctx, session.doc, 'A bedtime story for my 5-year-old about a sleepy owl')).toMatchObject({ kind: 'storybook', pages: 4 });
    expect(draftShapeOf(ctx, session.doc, 'A sleepy owl.\nFormat: 8-page comic, portrait, left to right.')).toBeNull();
    expect(draftShapeOf(ctx, session.doc, 'A heist in Lisbon')).toBeNull();
  });
});
