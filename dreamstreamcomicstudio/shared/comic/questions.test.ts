// When the Director's question is over (questions.ts): one test per way it can close, the way it stays open, and the
// words a closed one reads. Synthetic docs only; no network, $0.
import { describe, expect, it } from 'vitest';
import { needsYouOf } from './attention';
import { createEmptyDoc, normalizeDoc, type Card, type ComicDoc, type Msg } from './doc';
import { applyOps } from './ops';
import { QUESTION_CLOSED_WORDS, actionMovesOn, comicFinished, comicPublished, openQuestionOf, questionStampOps, type QuestionOptions } from './questions';
import { cardSettle, isHiddenSettle, isOpenQuestion, matchChoices, outcomeForModel, summaryOf } from './settle';
import { stageFacts } from './stage';
import { summarizeComicWork } from './workspaceActivity';

const ASSET = { path: 'u/user-1/p/p1/page/1.webp', at: 1 };
const drawn = { status: 'ready', asset: ASSET } as unknown as ComicDoc['cover']['render'];

const ask = (id = 'q', over: Record<string, unknown> = {}): Card =>
  ({ type: 'options', id, question: 'Shall we plan the 16-page layout now?', choices: [{ id: 'a', label: 'Plan the new layout' }, { id: 'b', label: 'Keep it as it is' }], allowCustom: true, ...over }) as Card;
const conflict = (id = 'k', pageId = 'p1', over: Record<string, unknown> = {}): Card =>
  ({ type: 'conflict', id, items: [{ id: 'i1', where: { label: 'page 1', pageId }, mine: 'Hello', theirs: 'Hi', proposed: [], ...over }] }) as unknown as Card;
const user = (id: string, at: number, text = 'something else'): Msg => ({ id, role: 'user', text, at });
const bot = (id: string, at: number, over: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text: 'Here.', at, ...over });
const comic = (conversation: Msg[], over: Partial<ComicDoc> = {}): ComicDoc => ({ ...createEmptyDoc('p1'), conversation, ...over });
const page = (id: string, n: number): ComicDoc['pages'][number] => ({ id, n, panels: [{ id: `${id}-1`, lines: [] }], render: drawn }) as unknown as ComicDoc['pages'][number];
const published = (publishedAt: number): Partial<ComicDoc> => ({ pages: [page('p1', 1)], publication: { status: 'live', publishedAt } as unknown as ComicDoc['publication'] });

const RUN = { type: 'renders', id: 'r', targets: [], label: 'Drawing 8 pages' } as unknown as Card;
const ASKED = [user('u1', 1), bot('a1', 2, { cards: [ask()] })];
const stateOf = (doc: ComicDoc, opts: QuestionOptions = {}, at: [number, number] = [1, 0]) => {
  const card = doc.conversation[at[0]].cards![at[1]];
  return { card, settle: cardSettle(doc, at[0], card, { ...(opts.visitFrom !== undefined ? { visitFrom: opts.visitFrom } : {}) }) };
};

/** Every surface agrees that the question is over: one quiet line, no attention, no next step, no queue held. */
const expectClosed = (doc: ComicDoc, why: keyof typeof QUESTION_CLOSED_WORDS, opts: QuestionOptions = {}) => {
  const { card, settle } = stateOf(doc, opts);
  expect(settle).toMatchObject({ state: 'settled', closed: why });
  expect(isHiddenSettle(card, settle)).toBe(false);
  expect(summaryOf(card, doc, settle)).toMatchObject({ tone: 'quiet', text: card.type === 'conflict' ? 'Left as yours' : QUESTION_CLOSED_WORDS[why] });
  expect(isOpenQuestion(doc, null, opts.visitFrom)).toBe(false);
  if (opts.visitFrom === undefined) {
    expect(needsYouOf(doc)?.why).not.toBe('question');
    expect(stageFacts(doc).next).not.toBe('answer_director');
    expect(summarizeComicWork(doc).attention).not.toBe('question');
  }
};

describe('a question is open only while it is the last thing between the person and the Director', () => {
  it('stands while nothing came after it, on every surface', () => {
    const doc = comic(ASKED);
    expect(stateOf(doc).settle.state).toBe('open');
    expect(openQuestionOf(doc)?.card.id).toBe('q');
    expect(isOpenQuestion(doc)).toBe(true);
    expect(needsYouOf(doc)).toMatchObject({ why: 'question', key: 'card:a1:q' });
    expect(stageFacts(doc).next).toBe('answer_director');
  });

  it('closes when they answer: what they chose, never "moved on"', () => {
    const doc = comic([user('u1', 1), bot('a1', 2, { cards: [ask('q', { answered: ['a'] })] })]);
    expect(openQuestionOf(doc)).toBeNull();
    const { card, settle } = stateOf(doc);
    expect(settle).toEqual({ state: 'settled', outcome: 'picked', picked: ['a'] });
    expect(summaryOf(card, doc, settle)).toEqual({ text: 'You chose Plan the new layout', tone: 'done', about: 'Shall we plan the 16-page layout now?' });
    // "2" typed in the message box is the second choice; never where the choices have numbers of their own.
    expect(matchChoices(card as never, '2')).toEqual(['b']);
    expect(matchChoices(ask('q', { choices: [{ id: 'a', label: '4 pages' }, { id: 'b', label: '2 pages' }] }) as never, '2')).toEqual([]);
  });

  it('closes when they send anything else', () => expectClosed(comic([...ASKED, user('u2', 3)]), 'sent'));

  it('closes at once while their message is on its way', () => {
    const doc = comic(ASKED);
    const pending = { text: 'draw page 2', status: 'sending' as const };
    expect(cardSettle(doc, 1, doc.conversation[1].cards![0], { pending })).toMatchObject({ state: 'settled', closed: 'sent', pending: true });
    expect(isOpenQuestion(doc, pending)).toBe(false);
  });

  it('closes when they tap Not now', () => {
    const doc = comic(ASKED);
    const ops = questionStampOps(doc, 'not_now', 3);
    expect(ops).toEqual([{ op: 'message_patch', id: 'a1', patch: { closedAsks: { q: { how: 'not_now', at: 3 } } } }]);
    const closed = applyOps(doc, ops);
    expectClosed(closed, 'not_now');
    expect(outcomeForModel(ask(), closed, cardSettle(closed, 1, ask(), { passedBy: 'user' }))).toBe('the creator said not now');
    // The stamp outlives a save and a load, and nothing is stamped twice.
    expect(stateOf(normalizeDoc(JSON.parse(JSON.stringify(closed)))).settle).toMatchObject({ closed: 'not_now' });
    expect(questionStampOps(closed, 'acted', 4)).toEqual([]);
    expect(questionStampOps(doc, 'not_now', 3, 'another')).toEqual([]);
  });

  it('closes when they do something else on the comic', () => expectClosed(applyOps(comic(ASKED), questionStampOps(comic(ASKED), 'acted', 3)), 'acted'));

  it('closes when work finishes under it, also work that began before it was asked', () => {
    const translated = bot('a2', 5, { runAt: 1, text: 'Translation finished.', nextSteps: [{ label: 'Read it', client: { type: 'open_reader' } }] });
    expectClosed(comic([...ASKED, translated]), 'work');
    const pagesDrawn = bot('a2', 5, { runAt: 1, text: '8 pages drawn.', cards: [RUN], nextSteps: [{ label: 'Read it', client: { type: 'open_reader' } }] });
    expectClosed(comic([...ASKED, pagesDrawn]), 'work');
    expectClosed(comic([...ASKED, bot('a2', 5, { text: 'All 12 pages are drawn.' })]), 'work');
  });

  it('stays open while that work is only under way: the Director may ask while it draws', () => {
    expect(openQuestionOf(comic([...ASKED, bot('a2', 3, { runAt: 1, text: 'Drawing 8 pages.', cards: [RUN] })]))?.card.id).toBe('q');
  });

  it('closes when they start something themselves, before it finishes', () => {
    expectClosed(comic([...ASKED, bot('a2', 5, { runAt: 5, text: 'Drawing 8 pages.', cards: [RUN] })]), 'acted');
  });

  it('stays open under a line that only tells: a notice, or words from the request that asked it', () => {
    const notice = bot('a2', 3, { text: '', cards: [{ type: 'notice', id: 'n', tone: 'info', text: 'Older versions were cleared.' } as Card] });
    expect(openQuestionOf(comic([...ASKED, notice]))?.card.id).toBe('q');
    expect(openQuestionOf(comic([...ASKED, bot('a2', 3, { runAt: 1, text: 'You have used half of this week.' })]))?.card.id).toBe('q');
  });

  it('closes when the Director asks something newer, in a later message or in the same reply', () => {
    const later = comic([...ASKED, bot('a2', 3, { cards: [ask('q2')] })]);
    expect(stateOf(later).settle).toMatchObject({ closed: 'newer' });
    expect(openQuestionOf(later)?.card.id).toBe('q2');
    expect(needsYouOf(later)?.key).toBe('card:a2:q2');
    const both = comic([user('u1', 1), bot('a1', 2, { cards: [ask(), conflict()] })], { pages: [page('p1', 1), { ...page('p2', 2), render: { status: 'none' } } as ComicDoc['pages'][number]] });
    expect(stateOf(both).settle).toMatchObject({ closed: 'newer' });
    expect(openQuestionOf(both)?.card.id).toBe('k');
    // The second one answered: the first is asked now.
    const next = comic([user('u1', 1), bot('a1', 2, { cards: [ask(), conflict('k', 'p1', { resolved: 'mine' })] })], { pages: both.pages });
    expect(openQuestionOf(next)?.card.id).toBe('q');
  });

  it('closes when what it asks about is gone', () => {
    const spot = (pageId: string) => ask('q', { choices: [{ id: 'a', label: 'Left', visual: { kind: 'spot', pageId, cell: 'tl', frame: 'page' } }, { id: 'b', label: 'Right', visual: { kind: 'spot', pageId, cell: 'tr', frame: 'page' } }] });
    const pages = [page('p1', 1), { ...page('p2', 2), render: { status: 'none' } } as ComicDoc['pages'][number]];
    expect(openQuestionOf(comic([user('u1', 1), bot('a1', 2, { cards: [spot('p1')] })], { pages }))?.card.id).toBe('q');
    expectClosed(comic([user('u1', 1), bot('a1', 2, { cards: [spot('gone')] })], { pages }), 'gone');
    expectClosed(comic([user('u1', 1), bot('a1', 2, { cards: [conflict('k', 'gone')] })], { pages }), 'gone');
  });

  it('closes when they publish after it, in a comic saved before the stamp existed too', () => {
    const doc = comic(ASKED, published(9));
    expect(comicPublished(doc)).toBe(true);
    expectClosed(doc, 'acted');
  });

  it('closes on a later visit to a published comic, and never on the visit it was asked in', () => {
    const doc = comic(ASKED, published(1));
    expect(stateOf(doc).settle.state).toBe('open');
    expect(stateOf(doc, { visitFrom: 1 }).settle.state).toBe('open');
    expectClosed(doc, 'finished', { visitFrom: 2 });
    // A comic still being made keeps its question for the next visit: it is the next thing to do.
    expect(stateOf(comic(ASKED), { visitFrom: 2 }).settle.state).toBe('open');
  });
});

describe('a finished comic is never waiting on a question', () => {
  it('published, with the question still open in the chat: the next step is its own, and it is not under Needs you', () => {
    const doc = comic(ASKED, published(1));
    expect(isOpenQuestion(doc)).toBe(true);
    expect(needsYouOf(doc)).toBeNull();
    expect(stageFacts(doc).next).toBe('read');
    expect(summarizeComicWork(doc).attention).toBeNull();
  });

  it('every page and the cover drawn, not published: publishing is next', () => {
    const base = createEmptyDoc('p1');
    const doc = comic(ASKED, { pages: [page('p1', 1)], cover: { ...base.cover, render: drawn } });
    expect(comicFinished(doc)).toBe(true);
    expect(needsYouOf(doc)?.why).not.toBe('question');
    expect(stageFacts(doc).next).not.toBe('answer_director');
  });

  it('an approval still waits on a published comic: money keeps its own rules', () => {
    const doc = comic(ASKED, { ...published(9), gate: { id: 'g1', status: 'open', title: 'Redraw page 1', estimateUsd: 0.07, reason: 'confirm' } as unknown as ComicDoc['gate'] });
    expect(needsYouOf(doc)).toMatchObject({ why: 'approval' });
  });
});

describe('what counts as doing something else', () => {
  it.each(['render_pages', 'translate', 'publish', 'choose_style', 'approve_gate', 'plan_pages', 'start_director_draft'])('%s moves them on', (type) => expect(actionMovesOn({ type })).toBe(true));
  it.each(['close_question', 'pick_option', 'resolve_conflict', 'cancel', 'note_quiet'])('%s does not', (type) => expect(actionMovesOn({ type })).toBe(false));
  it('an edit does; upkeep the app sends by itself does not', () => {
    expect(actionMovesOn({ type: 'patch', ops: [{ op: 'line', panelId: 'x' }] })).toBe(true);
    expect(actionMovesOn({ type: 'patch', ops: [{ op: 'asset_meta' }] })).toBe(false);
    expect(actionMovesOn({ type: 'patch', ops: [{ op: 'ref_remove', owner: { kind: 'inbox' }, path: 'x' }] })).toBe(false);
    expect(actionMovesOn({ type: 'patch', ops: [] })).toBe(false);
  });
});
