// Picked for you and ask_user v2 (docs/features/live-agent.md § Picked for you): the stored card's checks, how a Picked
// card settles, and the chip table per voice. Synthetic data only.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, isChoiceAction, normalizeDoc, normalizeOptionsCard, NON_SPEND_ACTION_TYPES, type Card, type ComicDoc, type Msg, type NextStep } from './doc';
import { buildSettleIndex, carriesAsk, cardSettle, isOpenQuestion, isPickedCard, outcomeForModel, summaryOf } from './settle';
import { chipPolicy, comicDone, isBlockingCard, isQuietStep, isReadToMeStep, isYouDecide, MAKE_ANOTHER, MUST_ASK_ABOUTS, offersYouDecide, PICK_A_LOOK, READ_IT, READ_TO_ME, voiceChips, voiceSteps, YOU_DECIDE } from './chipPolicy';

type OptionsCard = Extract<Card, { type: 'options' }>;

const picked = (extra: Partial<OptionsCard> = {}): OptionsCard => ({
  type: 'options',
  id: 'pk1',
  question: 'I made it 6 pages.',
  about: 'pages',
  blocking: false,
  picked: 'p6',
  choices: [
    { id: 'p4', label: '4 pages', visual: { kind: 'pages', count: 4 }, action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: 4 } }] } },
    { id: 'p6', label: '6 pages', visual: { kind: 'pages', count: 6 }, action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: 6 } }] } },
    { id: 'p8', label: '8 pages', visual: { kind: 'pages', count: 8 }, action: { type: 'patch', ops: [{ op: 'format', patch: { pageCount: 8 } }] } }
  ],
  ...extra
});

const docWith = (...conversation: Msg[]): ComicDoc => ({ ...createEmptyDoc('d1', 'Test', 1), conversation });
const reply = (id: string, cards: Card[], at = 20): Msg => ({ id, role: 'assistant', text: 'Done.', at, cards });
const user = (id: string, text: string, at = 30): Msg => ({ id, role: 'user', text, at });

describe('the stored card (normalizeOptionsCard)', () => {
  it('keeps a free choice action and drops a spend one injected into the card', () => {
    const card = picked();
    card.choices[0] = { ...card.choices[0], action: { type: 'render_pages', quotedUsd: 1 } as never };
    const out = normalizeOptionsCard(card);
    expect(out.choices[0].action).toBeUndefined();
    expect(out.choices[1].action).toEqual({ type: 'patch', ops: [{ op: 'format', patch: { pageCount: 6 } }] });
  });

  it('drops a patch with an op a choice may not carry, and any non-choice action', () => {
    expect(isChoiceAction({ type: 'patch', ops: [{ op: 'page_delete', pageId: 'p1' }] })).toBe(false);
    expect(isChoiceAction({ type: 'approve_plan' })).toBe(false);
    expect(isChoiceAction({ type: 'use_preset', presetId: 'noir' })).toBe(true);
    expect(isChoiceAction({ type: 'patch', ops: [{ op: 'letter_style', patch: null }] })).toBe(true);
  });

  it('keeps one Recommended, a trimmed consequence, blocking only false, picked only a real choice', () => {
    const card = {
      ...picked(),
      blocking: true as unknown as false,
      picked: 'nope',
      choices: [
        { id: 'a', label: 'A', recommended: true as const, consequence: '  Two   pages,\n quick read ' },
        { id: 'b', label: 'B', recommended: true as const, consequence: '   ' }
      ]
    };
    const out = normalizeOptionsCard(card);
    expect(out.blocking).toBeUndefined();
    expect(out.picked).toBeUndefined();
    expect(out.choices[0]).toMatchObject({ recommended: true, consequence: 'Two pages, quick read' });
    expect(out.choices[1].recommended).toBeUndefined();
    expect(out.choices[1].consequence).toBeUndefined();
  });

  it('returns the same card when nothing needs fixing, and a v1 card untouched', () => {
    const v2 = picked();
    expect(normalizeOptionsCard(v2)).toBe(v2);
    const v1: OptionsCard = { type: 'options', id: 'q', question: 'Which?', choices: [{ id: 'a', label: 'A' }] };
    expect(normalizeOptionsCard(v1)).toBe(v1);
  });

  it('runs on every stored doc', () => {
    const card = picked();
    card.choices[2] = { ...card.choices[2], action: { type: 'render_cover', quotedUsd: 1 } as never };
    const doc = normalizeDoc({ ...docWith(reply('a1', [card])), id: 'd1' });
    const stored = doc.conversation[0].cards![0] as OptionsCard;
    expect(stored.choices[2].action).toBeUndefined();
    expect(stored.picked).toBe('p6');
  });

  it('pick_option is a free action', () => {
    expect(NON_SPEND_ACTION_TYPES.has('pick_option')).toBe(true);
  });
});

describe('a Picked card in the chat (settle)', () => {
  it('is not a question: it never holds the chat, never blocks chips', () => {
    const doc = docWith(user('u1', 'a comic about a fox', 10), reply('a1', [picked()]));
    expect(isPickedCard(doc.conversation[1].cards![0])).toBe(true);
    expect(carriesAsk(doc.conversation[1])).toBe(false);
    expect(isOpenQuestion(doc)).toBe(false);
    expect(isBlockingCard(picked(), doc)).toBe(false);
    expect(chipPolicy([{ label: 'Plan the pages' }], { voice: 'balanced', cards: [picked()], doc })).toHaveLength(1);
    expect(cardSettle(doc, 1, picked()).state).toBe('live');
  });

  it('settles to one line once the chat moves on: Picked for you, or You picked after a tap', () => {
    const doc = docWith(user('u1', 'a fox', 10), reply('a1', [picked()], 20), user('u2', 'make the fox red', 30));
    const s = cardSettle(doc, 1, picked());
    expect(s).toMatchObject({ state: 'settled', outcome: 'picked', picked: ['p6'] });
    expect(summaryOf(picked(), doc, s)).toEqual({ text: 'Picked for you: 6 pages', tone: 'done' });
    expect(outcomeForModel(picked(), doc, s)).toBe('picked for the creator: 6 pages');
    const tapped = picked({ picked: 'p8', answered: ['p8'] });
    const s2 = cardSettle(doc, 1, tapped);
    expect(summaryOf(tapped, doc, s2)).toEqual({ text: 'You picked 8 pages', tone: 'done' });
    expect(outcomeForModel(tapped, doc, s2)).toBe('the creator picked: 8 pages');
  });

  it('a tap stays live (another tile can still be picked) until the chat moves on', () => {
    const doc = docWith(user('u1', 'a fox', 10), reply('a1', [picked({ picked: 'p4', answered: ['p4'] })]));
    expect(cardSettle(doc, 1, doc.conversation[1].cards![0]).state).toBe('live');
  });

  it('a newer card about the same thing replaces the older one', () => {
    const older = picked();
    const newer = picked({ id: 'pk2', picked: 'p8' });
    const doc = docWith(user('u1', 'a fox', 10), reply('a1', [older], 20), reply('a2', [newer], 25));
    const index = buildSettleIndex(doc);
    expect(index.get('a1:pk1') ?? cardSettle(doc, 1, older)).toMatchObject({ state: 'settled' });
    expect(cardSettle(doc, 2, newer).state).toBe('live');
  });

  it('a typed message never answers a Picked card', () => {
    const doc = docWith(user('u1', 'a fox', 10), reply('a1', [picked()], 20));
    // This tab's message on its way moves the chat on: the card settles on what it picked, never on the typed words.
    const s = cardSettle(doc, 1, picked(), { pending: { text: '8 pages', status: 'sending' } });
    expect(s).toMatchObject({ state: 'settled', outcome: 'picked', picked: ['p6'], pending: true });
  });
});

describe('the chip table per voice', () => {
  const styles: NextStep = { label: 'Show me 3 styles', action: { type: 'render_style_options', quotedUsd: 0.1 } as never, usd: 0.1 };
  const sheets: NextStep = { label: 'Draw the character sheets', action: { type: 'render_sheets', quotedUsd: 0.2 } as never, usd: 0.2 };
  const plan: NextStep = { label: 'Plan the pages', say: 'Plan the pages' };
  const funnier: NextStep = { label: 'Make it funnier' };
  const twist: NextStep = { label: 'Add a twist on the last page' };
  const fresh = createEmptyDoc('d', 'T', 1);
  const done: ComicDoc = {
    ...fresh,
    planStatus: 'approved',
    cover: { ...fresh.cover, render: { status: 'ready', asset: { path: 'u/x/p/y/img/c.png' } } as never },
    pages: [{ id: 'p1', n: 1, layout: '', panels: [], render: { status: 'ready', asset: { path: 'u/x/p/y/img/a.png' } } } as never]
  };

  it('no voice gets the fillers', () => {
    for (const voice of ['young', 'simple', 'balanced', 'detailed'] as const) {
      expect(voiceSteps([plan, funnier, twist], voice, fresh).map((s) => s.label)).toEqual(['Plan the pages']);
    }
  });

  it('young and simple: Pick a look (free) instead of 3 styles, and no sheets before a plan', () => {
    for (const voice of ['young', 'simple'] as const) {
      const out = voiceSteps([styles, sheets, plan], voice, fresh);
      expect(out).toEqual([PICK_A_LOOK, plan]);
      expect(out[0].usd).toBe(0);
    }
    expect(voiceSteps([styles, sheets, plan], 'simple', { ...fresh, planStatus: 'approved' }).map((s) => s.label)).toEqual(['Pick a look', 'Draw the character sheets', 'Plan the pages']);
  });

  it('balanced and detailed keep their steps', () => {
    expect(voiceSteps([styles, sheets, plan], 'balanced', fresh)).toEqual([styles, sheets, plan]);
    expect(voiceSteps([styles, sheets, plan], 'detailed', fresh)).toEqual([styles, sheets, plan]);
  });

  it('done reads Read to me · Read it · Make another for young, Read it · Read to me · Make another for simple', () => {
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader', immersive: true } };
    const share: NextStep = { label: 'Share it', client: { type: 'open_share' } };
    expect(voiceSteps([read, share], 'young', done)).toEqual([READ_TO_ME, read, MAKE_ANOTHER]);
    expect(voiceSteps([share], 'simple', done).map((s) => s.label)).toEqual(['Read it', 'Read to me', 'Make another']);
    expect(voiceSteps([read, share], 'balanced', done)).toEqual([read, share]);
    // Read to me opens the book reading aloud; a Read to me the server already sent is not doubled.
    expect(READ_TO_ME.client).toEqual({ type: 'open_reader', immersive: true, readAloud: true });
    expect(voiceSteps([READ_TO_ME, read], 'young', done)).toEqual([READ_TO_ME, read, MAKE_ANOTHER]);
  });

  it('Make another is quiet: it never counts toward the voice’s cap of two', () => {
    for (const voice of ['young', 'simple'] as const) {
      const steps = voiceSteps([], voice, done);
      expect(chipPolicy(steps, { voice }), voice).toEqual(steps);
      expect(chipPolicy(steps.map((step) => ({ step })), { voice, stepOf: (c) => c.step }), voice).toHaveLength(3);
    }
    expect(isQuietStep(MAKE_ANOTHER)).toBe(true);
    expect(isQuietStep(READ_TO_ME)).toBe(false);
    // Without it, the cap holds as before.
    expect(chipPolicy([READ_TO_ME, READ_IT, { label: 'Share it' }], { voice: 'young' })).toEqual([READ_TO_ME, READ_IT]);
  });

  it('"Read to me" said as words opens the reader reading aloud', () => {
    expect(isReadToMeStep(READ_TO_ME)).toBe(true);
    expect(isReadToMeStep(READ_IT)).toBe(false);
    expect(voiceSteps([{ label: 'Read to me' }], 'balanced', done)).toEqual([READ_TO_ME]);
  });

  it('a page out of date or a cover still to draw is work left: its fix chip stays, never Make another', () => {
    const redraw: NextStep = { label: 'Redraw the out-of-date pages', action: { type: 'render_pages', quotedUsd: 0.2 } as never, usd: 0.2 };
    const cover: NextStep = { label: 'Make the cover', action: { type: 'render_cover', quotedUsd: 0.1 } as never, usd: 0.1 };
    const read: NextStep = { label: 'Read it', client: { type: 'open_reader' } };
    const share: NextStep = { label: 'Share it', client: { type: 'open_share' } };
    // The hero's look changed after page 1 was drawn (its stored hash no longer matches), and the cover is undrawn.
    const stale: ComicDoc = {
      ...done,
      cover: { ...fresh.cover },
      pages: [{ ...(done.pages[0] as object), render: { status: 'ready', asset: { path: 'u/x/p/y/img/a.png' }, specHash: 'old-hash' } } as never]
    };
    expect(comicDone(stale)).toBe(false);
    expect(comicDone({ ...done, cover: { ...fresh.cover } })).toBe(false);
    expect(comicDone(done)).toBe(true);
    // "No cover": the comic waits for none.
    expect(comicDone({ ...done, cover: { ...fresh.cover }, book: { ...fresh.book!, cover: 'none' } })).toBe(true);
    for (const voice of ['young', 'simple'] as const) {
      const out = voiceSteps([redraw, cover, read, share], voice, stale);
      // The changed page first; the cover once the pages are right.
      expect(out.slice(0, 2), voice).toEqual([redraw, read]);
      expect(out.map((s) => s.label), voice).not.toContain('Make another');
      const uncovered = voiceSteps([cover, read, share], voice, { ...done, cover: { ...fresh.cover } });
      expect(uncovered[0], voice).toEqual(cover);
      expect(uncovered.map((s) => s.label), voice).not.toContain('Make another');
    }
  });

  it('on a done comic a step the turn added stays first (a retry, words to say), with Read it after it', () => {
    const retry: NextStep = { label: 'Try again', say: 'make her wave' };
    const share: NextStep = { label: 'Share it', client: { type: 'open_share' } };
    expect(voiceSteps([retry, share], 'young', done)).toEqual([retry, READ_IT]);
  });

  it('a legacy "Read it" said as words opens the reader (never a message to the Director), in every voice', () => {
    type Chip = { step: NextStep; legacy?: boolean };
    const words: Chip[] = [{ step: { label: 'Read it' }, legacy: true }, { step: { label: 'Make another' }, legacy: true }];
    for (const voice of ['young', 'simple', 'balanced'] as const) {
      const out = voiceChips(words, voice, done, (c) => c.step, (step) => ({ step }));
      expect(out, voice).toContainEqual({ step: READ_IT });
      // Young hears Read to me first; the others read first.
      expect(out[0], voice).toEqual({ step: voice === 'young' ? READ_TO_ME : READ_IT });
      expect(out.some((c) => c.legacy), voice).toBe(false);
    }
  });
});

describe('"You decide" on a question', () => {
  const question = (extra: Partial<OptionsCard> = {}): OptionsCard => ({
    type: 'options',
    id: 'q1',
    question: 'Who is the hero?',
    choices: [
      { id: 'a', label: 'The fox', consequence: 'Page 1 opens in the woods', recommended: true },
      { id: 'b', label: 'The owl', consequence: 'Page 1 opens at night' }
    ],
    ...extra
  });

  it('an open question offers it; a Picked card does not (it is already decided)', () => {
    expect(offersYouDecide(question())).toBe(true);
    expect(offersYouDecide(picked())).toBe(false);
    expect(offersYouDecide(null)).toBe(false);
    expect(offersYouDecide({ type: 'notice', id: 'n', tone: 'info', text: 'Saved' })).toBe(false);
  });

  it('a must-ask never offers it: who is in a photo, which edit wins, who says a line', () => {
    for (const about of MUST_ASK_ABOUTS) expect(offersYouDecide(question({ about }))).toBe(false);
    // Any other subject keeps it.
    expect(offersYouDecide(question({ about: 'pages' }))).toBe(true);
  });

  it('the chip sends words the Director reads as handing it the choice', () => {
    expect(isYouDecide(YOU_DECIDE)).toBe(true);
  });
});
