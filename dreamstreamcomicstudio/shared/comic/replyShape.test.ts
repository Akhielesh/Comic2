import { describe, expect, it } from 'vitest';
import type { Card, ComicDoc } from './doc';
import {
  CARD_PLACE,
  cardPlaceOf,
  endsWithQuestion,
  foldedStep,
  hasBookCard,
  hidesOnScreen,
  placeInReply,
  saysAlready,
  shapeCards,
  WHAT_WOULD_YOU_CHANGE,
  withoutRepeats,
  type ReplyView
} from './replyShape';
import { CARD_SETTLE_RULES } from './settle';

const book = (status = 'proposed'): ReplyView['doc'] => ({ workPlan: { id: 'wp1', kind: 'book', status, steps: [], createdAt: 1 } }) as unknown as ComicDoc;
const none = {} as ReplyView['doc'];
const view = (over: Partial<ReplyView> = {}): ReplyView => ({ doc: none, live: () => true, text: '', ...over });
const types = (cards: Card[]) => cards.map((c) => c.type);
const card = (c: Record<string, unknown>): Card => ({ id: `k_${String(c.type)}`, ...c }) as unknown as Card;

const renders = (id: string, pages: string[]): Card => card({ type: 'renders', id, label: 'Drawing pages', targets: pages.map((p) => ({ kind: 'page', id: p })) });
const question = card({ type: 'options', question: 'Who is in this photo?', choices: [{ id: 'a', label: 'Bo' }], about: 'photo_person' });
const picked = (about: string): Card => card({ type: 'options', id: `p_${about}`, question: 'Picked for you', choices: [{ id: 'a', label: '8' }], blocking: false, about });
const bookCard = card({ type: 'work_plan', planId: 'wp1', kind: 'book', steps: [] });
const note = (over: Record<string, unknown> = {}): Card => card({ type: 'notice', tone: 'info', text: 'I picked Noir ink.', ...over });

describe('CARD_PLACE', () => {
  it('places every card type the comic can store, and an unknown or feature card is never folded', () => {
    expect(Object.keys(CARD_PLACE).sort()).toEqual(Object.keys(CARD_SETTLE_RULES).sort());
    expect(cardPlaceOf('some_newer_card')).toBe('main');
    expect(cardPlaceOf('toString')).toBe('main');
    expect(placeInReply(card({ type: 'some_newer_card' }), view())).toBe('main');
  });
});

describe('shapeCards', () => {
  it('keeps one main card: pictures before pages before the rest', () => {
    const out = shapeCards([card({ type: 'cast', characterIds: [] }), card({ type: 'breakdown' }), renders('r', ['p1'])], view());
    expect(types(out.main)).toEqual(['renders']);
    expect(types(out.folded)).toEqual(['cast', 'breakdown']);
  });

  it('a question comes first, keeps the pictures, and leaves every other view out', () => {
    const out = shapeCards([renders('r', ['p1']), card({ type: 'breakdown' }), question], view());
    expect(types(out.main)).toEqual(['options', 'renders']);
  });

  it('beside the Book card alone, what the person asked to choose from stays; beside a question it waits', () => {
    for (const type of ['style_presets', 'variations', 'research']) {
      const asked = card({ type });
      expect(types(shapeCards([bookCard, asked, card({ type: 'breakdown' })], view({ doc: book() })).main).sort()).toEqual([type, 'work_plan'].sort());
      expect(types(shapeCards([bookCard, asked, question], view({ doc: book() })).main)).not.toContain(type);
    }
  });

  it('never folds a card that must be seen, whatever stands beside it', () => {
    const must = [
      card({ type: 'conflict', items: [{ id: 'i' }] }),
      question,
      card({ type: 'gate', gateId: 'g' }),
      bookCard,
      card({ type: 'publish', mode: 'publish', status: 'pending' }),
      card({ type: 'credit' }),
      card({ type: 'model_outage', modelId: 'm', options: [] }),
      card({ type: 'style_check', pageId: 'p1' }),
      note({ id: 'w', tone: 'warn', text: 'Page 2 waits.' }),
      note({ id: 'f', text: 'Page 3 is full.', fixes: [{ label: 'Fit it', action: { type: 'patch', ops: [] } }] }),
      card({ type: 'source_note', code: 'x' }),
      card({ type: 'draft_offer', idea: 'x' }),
      card({ type: 'structure_change', state: 'staged', words: 'Swap', before: [], after: [], stamps: {} }),
      card({ type: 'share' })
    ];
    const out = shapeCards([renders('r', ['p1']), card({ type: 'recap' }), ...must], view({ doc: book(), text: 'Page 2 waits. Page 3 is full.' }));
    for (const c of must) expect(out.main, c.type).toContain(c);
    expect(types(out.folded)).toEqual(['recap']);
  });

  it('orders several: safety, the stopped run, the question, Approve, pictures', () => {
    const out = shapeCards(
      [renders('r', ['p1']), bookCard, question, card({ type: 'credit' }), card({ type: 'conflict', items: [] }), note({ tone: 'warn', text: 'Kept it gentle.' })],
      view({ doc: book() })
    );
    expect(types(out.main)).toEqual(['notice', 'credit', 'conflict', 'options', 'work_plan', 'renders']);
  });

  it('a review of the comic is always shown, after an open Approve, and is the only view of its reply', () => {
    const review = card({ type: 'review', lines: ['changed:cover'] });
    const gate = card({ type: 'gate', gateId: 'g1' });
    expect(types(shapeCards([review, gate], view()).main)).toEqual(['gate', 'review']);
    expect(types(shapeCards([card({ type: 'versions' }), review, card({ type: 'breakdown' })], view()).main)).toEqual(['review']);
    expect(types(shapeCards([review, renders('r', ['p1'])], view()).main)).toEqual(['renders', 'review']);
    // An empty one still says what the checks have: it answers a complaint.
    expect(types(shapeCards([card({ type: 'review', lines: [] })], view()).main)).toEqual(['review']);
    expect(hidesOnScreen(review, { text: '', waiting: true })).toBe(false);
  });

  it('an approval that closed in the same turn no longer holds the reply', () => {
    const out = shapeCards([card({ type: 'gate', gateId: 'old' }), card({ type: 'cast', characterIds: [] })], view({ live: (c) => c.type !== 'gate' }));
    expect(types(out.main)).toEqual(['cast']);
  });

  it('runs started by one reply each keep their progress, unless another card shows the same pictures', () => {
    const out = shapeCards([renders('a', ['p1', 'p2']), renders('b', ['p2']), renders('c', ['p3'])], view());
    expect(out.main.map((c) => c.id)).toEqual(['a', 'c']);
    expect(out.folded.map((c) => c.id)).toEqual(['b']);
  });

  it('a recap or ideas card shows only when it was asked for', () => {
    const cards = [card({ type: 'ideas', ideas: [] }), card({ type: 'recap' })];
    expect(shapeCards(cards, view()).main).toEqual([]);
    expect(types(shapeCards(cards, view({ asked: new Set(['ideas']) })).main)).toEqual(['ideas']);
    // Beside a question it waits, asked for or not.
    expect(types(shapeCards([...cards, question], view({ asked: new Set(['ideas']) })).main)).toEqual(['options']);
  });

  it('the Book card already shows the pages and the picked length: neither is said twice', () => {
    const cards = [card({ type: 'breakdown' }), picked('pages')];
    expect(shapeCards(cards, view({ doc: book() })).main).toEqual([]);
    // Without a Book card the pick is the only way to change it: it stays, under the pages.
    expect(types(shapeCards(cards, view()).main)).toEqual(['breakdown', 'options']);
    expect(types(shapeCards([picked('pages')], view()).main)).toEqual(['options']);
    // The Book card has no tile for what a drawing is for, so that card stays.
    expect(types(shapeCards([picked('drawing')], view({ doc: book() })).main)).toEqual(['options']);
    // The person asked to see the plan.
    expect(types(shapeCards([card({ type: 'breakdown' })], view({ doc: book('running'), asked: new Set(['breakdown']) })).main)).toEqual(['breakdown']);
  });

  it('an approval keeps its own page list', () => {
    const own = card({ type: 'breakdown', gateId: 'g' });
    expect(types(shapeCards([own, card({ type: 'gate', gateId: 'g' })], view()).main).sort()).toEqual(['breakdown', 'gate']);
  });

  it('a card that holds an Undo folds only when the receipt holds one too', () => {
    const layout = card({ type: 'layout_change', changes: [] });
    expect(types(shapeCards([layout], view()).main)).toEqual(['layout_change']);
    const receipt = { items: [{ id: 'page:p1', kind: 'page', target: 'Page 1', label: 'New layout', undoable: true }] } as unknown as ReplyView['receipt'];
    expect(shapeCards([layout], view({ receipt })).folded).toEqual([layout]);
    const locked = { items: [{ id: 'page:p1', kind: 'page', target: 'Page 1', label: 'New layout', undoable: false }] } as unknown as ReplyView['receipt'];
    expect(shapeCards([layout], view({ receipt: locked })).main).toEqual([layout]);
  });

  it('title ideas are nowhere else, an empty "While it draws" card is', () => {
    expect(shapeCards([card({ type: 'finishing' })], view()).main).toEqual([]);
    expect(types(shapeCards([card({ type: 'finishing', titles: ['Moon Mail'] })], view()).main)).toEqual(['finishing']);
  });

  it('an info line folds only when the reply already says it', () => {
    expect(shapeCards([note()], view({ text: 'Your comic is planned. I picked Noir ink.' })).main).toEqual([]);
    expect(types(shapeCards([note()], view({ text: 'Your comic is planned.' })).main)).toEqual(['notice']);
    // Part of a longer word is not the same line.
    expect(types(shapeCards([note({ text: 'Page 1' })], view({ text: 'Page 12 is drawn.' })).main)).toEqual(['notice']);
  });

  it('survives what an old or broken document holds', () => {
    expect(shapeCards([null, 3, {}] as unknown as Card[], view())).toEqual({ main: [], folded: [] });
    expect(shapeCards(undefined as unknown as Card[], view())).toEqual({ main: [], folded: [] });
  });
});

describe('what the chat leaves out of an older reply', () => {
  it('only a repeated info line, and a recap or ideas beside an open question or Approve', () => {
    expect(hidesOnScreen(note(), { text: 'I picked **Noir ink**.', waiting: false })).toBe(true);
    expect(hidesOnScreen(note({ tone: 'error' }), { text: 'I picked Noir ink.', waiting: false })).toBe(false);
    expect(hidesOnScreen(note({ fixes: [{ label: 'Undo it', action: { type: 'patch', ops: [] } }] }), { text: 'I picked Noir ink.', waiting: true })).toBe(false);
    expect(hidesOnScreen(card({ type: 'ideas', ideas: [] }), { text: '', waiting: true })).toBe(true);
    expect(hidesOnScreen(card({ type: 'ideas', ideas: [] }), { text: '', waiting: false })).toBe(false);
    for (const type of Object.keys(CARD_PLACE) as Card['type'][]) {
      if (type === 'notice' || type === 'recap' || type === 'ideas') continue;
      expect(hidesOnScreen(card({ type }), { text: '', waiting: true }), type).toBe(false);
    }
  });
});

describe('words', () => {
  it('knows a sentence the reply already says, in any script', () => {
    expect(saysAlready('Zwei Seiten sind fertig. Weiter geht es.', 'zwei Seiten sind fertig')).toBe(true);
    expect(saysAlready('２ページ描きました。', '２ページ描きました')).toBe(true);
    expect(saysAlready('Anything', '…')).toBe(false);
  });
  it('knows when the words end with the question', () => {
    expect(endsWithQuestion('I read your photos. Who is in these photos?', 'Who is in these photos?')).toBe(true);
    expect(endsWithQuestion('Who is in these photos? Tell me when ready.', 'Who is in these photos?')).toBe(false);
  });
  it('drops a sentence said twice and nothing else', () => {
    expect(withoutRepeats('Now 8 pages. The fox is red. Now 8 pages.')).toBe('Now 8 pages. The fox is red.');
    expect(withoutRepeats('Now 8 pages. The fox is red.')).toBe('Now 8 pages. The fox is red.');
    expect(withoutRepeats('Yes.\n\nPage 1 is red.')).toBe('Yes.\n\nPage 1 is red.');
  });
});

describe('the chip a folded view leaves', () => {
  it('ideas leave one question; pages, people and looks open their tab; the rest is elsewhere already', () => {
    expect(foldedStep(card({ type: 'ideas', ideas: [] }))).toEqual(WHAT_WOULD_YOU_CHANGE);
    expect(foldedStep(card({ type: 'cast', characterIds: [] }))?.client).toEqual({ type: 'open_tab', tab: 'cast' });
    expect(foldedStep(card({ type: 'recap' }))).toBeNull();
  });
  it('a book on offer, being made or paused is on its card; a finished or declined one is not', () => {
    expect(['proposed', 'running', 'paused'].map((s) => hasBookCard(book(s)))).toEqual([true, true, true]);
    expect(['done', 'declined', 'replaced'].map((s) => hasBookCard(book(s)))).toEqual([false, false, false]);
    expect(hasBookCard({ workPlan: { kind: 'run', status: 'running' } } as unknown as ComicDoc)).toBe(false);
  });
});
