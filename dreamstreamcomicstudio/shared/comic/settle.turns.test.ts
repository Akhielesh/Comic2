// Q-SETTLE: an option is live only while it is the newest ask and nobody has answered it. Every card kind, driven by
// stored message sequences: (a) the person taps one (what the server stores for that tap), (b) the person types a new
// message instead, (c) the turn moves on (a later assistant message: an action's result, a job's outcome), (d) the
// page reloads (the same stored doc, read again from JSON). Plus the guard that ties every card type to a rule.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, DEFAULT_BOOK, DEFAULT_READER, type Card, type ComicDoc, type Msg } from './doc';
import { pageStamp } from './structure/stamp';
import { makeSampleDoc } from '../../components/comicstudio/conversation/testing/fixtures';
import { costFormat } from '../../components/comicstudio/conversation/cost';
import {
  CARD_SETTLE_RULES,
  buildSettleIndex,
  cardSettle,
  gateClosedFor,
  carriesAsk,
  isHiddenSettle,
  isOpenQuestion,
  movesOn,
  finishingPicks,
  outcomeForModel,
  settleKey,
  summaryOf,
  type CardSettle
} from './settle';

const DOLLARS = costFormat({ governed: false });

const user = (id: string, text: string, at = 20): Msg => ({ id, role: 'user', text, at });
const reply = (id: string, cards: Card[] = [], at = 10, extra: Partial<Msg> = {}): Msg => ({ id, role: 'assistant', text: 'Here you go.', at, ...(cards.length ? { cards } : {}), ...extra });
/** A later assistant turn with no user message: what an action or a job posts (jobs.ts assistantMessage). */
const laterTurn = (id = 'a_later'): Msg => ({ id, role: 'assistant', text: 'Locked “Inky noir”. Every sheet and page now follows it.', at: 30, nextSteps: [{ label: 'Plan the pages' }] });
/** An info-only notice message (a history budget notice, an archive eviction): not an ask. */
const infoOnly = (id = 'a_info'): Msg => {
  const text = 'Version archive is full (40): removed 2 oldest unstarred versions that nothing uses.';
  return { id, role: 'assistant', text, at: 30, cards: [{ type: 'notice', id: `${id}_n`, tone: 'info', text }] };
};
/** The message a run of pages posts when it starts. */
const drawingStarts = (id = 'a_draw', extra: Partial<Msg> = {}): Msg => reply(id, [{ type: 'renders', id: `${id}_r`, targets: [{ kind: 'page', id: 'pg_any' }], label: 'Drawing 1 page' }], 30, extra);
const reload = (doc: ComicDoc): ComicDoc => JSON.parse(JSON.stringify(doc)) as ComicDoc;

const settleIn = (doc: ComicDoc, cardId: string): CardSettle => {
  for (const [i, m] of doc.conversation.entries()) {
    const card = (m.cards || []).find((c) => c.id === cardId);
    if (card) return cardSettle(doc, i, card);
  }
  throw new Error(`no card ${cardId}`);
};
const cardIn = (doc: ComicDoc, cardId: string): Card => doc.conversation.flatMap((m) => m.cards || []).find((c) => c.id === cardId)!;

const base = makeSampleDoc();
const [p1] = base.pages;
const look: Extract<Card, { type: 'options' }> = {
  type: 'options',
  id: 'k_q',
  question: 'Which look?',
  allowCustom: true,
  choices: [
    { id: 'c1', label: 'Noir ink' },
    { id: 'c2', label: 'Crayon' }
  ]
};
const workSteps = [{ id: 'pages', kind: 'pages' as const, label: 'Draw 2 pages', count: 2, usd: 0.1, status: 'todo' as const }, { id: 'ready', kind: 'ready' as const, label: 'Ready to publish', usd: 0, status: 'todo' as const }];
const workPlanCard: Card = { type: 'work_plan', id: 'k_wp', planId: 'wp1', kind: 'run', steps: workSteps };
const workPlan = (status: 'proposed' | 'running' | 'paused' | 'done' | 'declined') => ({ id: 'wp1', kind: 'run' as const, status, steps: workSteps, createdAt: 1 });
const openGate = { id: 'g1', action: { type: 'render_pages' as const }, title: 'Draw 2 pages', summary: '2 pages', estimateUsd: 0.12, imageCount: 2, model: 'Nano Banana', createdAt: 1, status: 'open' as const, reason: 'first_render' as const };

const pageView = { id: p1.id, n: 1, pictures: [{ id: 'pn_view', tag: '1', box: [0, 0, 1, 1] as [number, number, number, number] }] };

/** A change to a drawn page, waiting for Approve. */
const proposal: Card = { type: 'structure_change', id: 'k_prop', state: 'staged', words: 'Swap panels 1 and 2 on page 1', before: [pageView], after: [pageView], stamps: { [p1.id]: pageStamp(p1) }, edits: [{ do: 'swap_panels', pageId: p1.id, a: 'a', b: 'b' }] };

interface KindCase {
  type: Card['type'];
  card: Card;
  /** Doc overrides the card needs to render (and to read as not running). */
  doc?: Partial<ComicDoc>;
  /** (a) The stored result of a tap. `card` replaces the stored card; `after` follows its message; `doc` patches it. */
  /** The later studio message that settles it, when any later turn would not (looks stay open until drawing starts). */
  moves?: Msg;
  tap?: { card?: Card; after?: Msg[]; doc?: Partial<ComicDoc>; expect: Partial<CardSettle> };
  /** The card is still the newest ask with nothing after it. */
  fresh: CardSettle['state'];
}

const KINDS: KindCase[] = [
  { type: 'options', card: look, fresh: 'open', tap: { card: { ...look, answered: ['c1'] }, expect: { state: 'settled', outcome: 'picked', picked: ['c1'] } } },
  {
    type: 'conflict',
    card: { type: 'conflict', id: 'k_conf', items: [{ id: 'i1', where: { pageId: p1.id, label: 'page 1 · panel 1' }, mine: 'A', theirs: 'B', proposed: [] }] },
    fresh: 'open',
    tap: { card: { type: 'conflict', id: 'k_conf', items: [{ id: 'i1', where: { pageId: p1.id, label: 'page 1 · panel 1' }, mine: 'A', theirs: 'B', proposed: [], resolved: 'mine' }] }, expect: { state: 'settled', outcome: 'resolved' } }
  },
  {
    type: 'gate',
    card: { type: 'gate', id: 'k_gate', gateId: 'g1' },
    doc: { gate: { ...openGate, status: 'approved' } },
    fresh: 'settled',
    tap: { card: { type: 'gate', id: 'k_gate', gateId: 'g1', closed: gateClosedFor(openGate, 'approved', 'user', 5) } as Card, expect: { state: 'settled', outcome: 'closed' } }
  },
  { type: 'plan', card: { type: 'plan', id: 'k_plan' }, fresh: 'live', tap: { after: [reply('a_progress', [{ type: 'renders', id: 'k_plan_r', targets: [{ kind: 'page', id: p1.id }], label: 'Drawing 1 page' }], 30)], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'breakdown', card: { type: 'breakdown', id: 'k_bd', view: 'plan' }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  // The looks stay open to compare until the person's next message or until drawing starts: a pick posts nothing.
  { type: 'style_choice', card: { type: 'style_choice', id: 'k_sc' }, fresh: 'live', moves: drawingStarts(), tap: { after: [drawingStarts()], doc: { style: { ...base.style, status: 'locked', name: 'Inky noir' } }, expect: { state: 'settled', outcome: 'passed' } } },
  {
    type: 'style_presets',
    card: { type: 'style_presets', id: 'k_sp', presetIds: ['noir-ink', 'watercolor'] },
    fresh: 'live',
    tap: { card: { type: 'style_presets', id: 'k_sp', presetIds: ['noir-ink', 'watercolor'], picked: 'noir-ink' }, after: [laterTurn()], expect: { state: 'settled', outcome: 'picked' } }
  },
  { type: 'cast', card: { type: 'cast', id: 'k_cast', characterIds: ['c_maya'] }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'recap', card: { type: 'recap', id: 'k_recap' }, fresh: 'live', tap: { after: [user('u_tap', 'Make it 6 pages')], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'renders', card: { type: 'renders', id: 'k_r', targets: [{ kind: 'page', id: p1.id }], label: 'Drawing page 1' }, fresh: 'live', tap: { after: [reply('a_r2', [{ type: 'renders', id: 'k_r2', targets: [{ kind: 'page', id: p1.id }], label: 'Again' }], 30)], expect: { state: 'settled', outcome: 'newer' } } },
  { type: 'versions', card: { type: 'versions', id: 'k_v', target: { kind: 'page', id: p1.id } }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'refs', card: { type: 'refs', id: 'k_refs', owner: { kind: 'character', id: 'c_maya' }, paths: ['u/x/r1.webp'] }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'translation', card: { type: 'translation', id: 'k_tr', languages: ['te'] }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'history', card: { type: 'history', id: 'k_h', view: 'list' } as Card, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'share', card: { type: 'share', id: 'k_share' }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'handmade_plan', card: { type: 'handmade_plan', id: 'k_hp', pages: 12, words: 640 }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  { type: 'publish', card: { type: 'publish', id: 'k_pub', mode: 'publish', status: 'pending' }, fresh: 'live', tap: { card: { type: 'publish', id: 'k_pub', mode: 'publish', status: 'done' }, expect: { state: 'settled', outcome: 'done' } } },
  {
    type: 'model_outage',
    card: { type: 'model_outage', id: 'k_out', modelId: 'nano-banana', options: [{ kind: 'wait_and_retry' }] as never },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  {
    type: 'notice',
    card: { type: 'notice', id: 'k_n', tone: 'warn', text: 'Page 1 has more words than its panel holds.', fixes: [{ label: 'Use the layout that fits', free: true, action: { type: 'patch', ops: [] } }] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  { type: 'research', card: { type: 'research', id: 'k_res', query: 'Mumbai rooftops', results: { items: [] } as never }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  {
    type: 'credit',
    card: { type: 'credit', id: 'k_credit', reason: 'stopped', payer: 'own_key', provider: 'openrouter', drawn: 1, notStarted: 2 },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  {
    type: 'work_plan',
    card: workPlanCard,
    doc: { workPlan: workPlan('done') },
    fresh: 'settled',
    tap: { card: { ...workPlanCard, closed: 'declined' } as Card, expect: { state: 'settled', outcome: 'closed' } }
  },
  {
    type: 'draft_offer',
    card: { type: 'draft_offer', id: 'k_offer', idea: 'A fox carries letters across a river.' },
    fresh: 'open',
    tap: { card: { type: 'draft_offer', id: 'k_offer', idea: 'A fox carries letters across a river.', answer: 'not_now' }, expect: { state: 'settled', outcome: 'picked', picked: ['not_now'] } }
  },
  {
    // "While it draws": a live view while the pages draw; Skip (stamped by the server) settles it at once.
    type: 'finishing',
    card: { type: 'finishing', id: 'k_fin', titles: ['The Kite That Flew Away'] },
    fresh: 'live',
    tap: { card: { type: 'finishing', id: 'k_fin', titles: ['The Kite That Flew Away'], skipped: true }, expect: { state: 'settled', outcome: 'skipped' } }
  },
  // What I learned from your drawings: a live view of the look; the Style panel keeps the live one once the chat moves on.
  { type: 'look', card: { type: 'look', id: 'k_look' }, fresh: 'live', tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } } },
  // Can't use that picture (STY-4): a status line with its closest looks; the next turn settles it to the reason.
  {
    type: 'source_note',
    card: { type: 'source_note', id: 'k_src', code: 'other_member', looks: ['ligne-claire', 'retro-pop', 'indie-risograph'] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // A layout change (LAY-1): a status line with before/after pages and Undo; the next turn settles it.
  {
    type: 'layout_change',
    card: { type: 'layout_change', id: 'k_lay', changes: [{ pageId: p1.id, n: 1, before: { layout: 'One full-page splash panel (panel 1).', sizes: ['splash'] }, after: { layout: 'One full-page splash panel (panel 1).', sizes: ['splash'] } }] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // Structure by conversation: a change that is made settles with the next turn (a proposal: STAYS_LIVE below).
  {
    type: 'structure_change',
    card: { type: 'structure_change', id: 'k_str', state: 'done', words: 'Swapped panels 1 and 2 on page 1.', before: [pageView], after: [pageView], stamps: {} },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  {
    type: 'variations',
    card: { type: 'variations', id: 'k_var', pageId: p1.id, n: 1, before: pageView, takes: [{ id: 't1', name: 'Big reveal', why: 'one big picture', view: pageView, edits: [{ do: 'set_layout', pageId: p1.id, layout: 'classic-trio' }] }] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // The review stays open to work through until the person's next message or a newer review.
  { type: 'review', card: { type: 'review', id: 'k_rev', lines: [`qc:${p1.id}:f1`, 'changed:cover'] }, fresh: 'live', moves: reply('a_rev2', [{ type: 'review', id: 'k_rev2', lines: [] }], 40), tap: { after: [user('u_tap', 'Look closer at page 1')], expect: { state: 'settled', outcome: 'passed' } } },
  {
    type: 'ideas',
    card: { type: 'ideas', id: 'k_idea', ideas: [{ id: `open_ending:${p1.id}`, title: 'Give the story one last beat', why: 'It stops mid-scene.', stamps: { [p1.id]: pageStamp(p1) }, say: 'Give the story a last beat.' }] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // A release look (PUB-1): a status line with the look before and after and Undo; the next turn settles it.
  {
    type: 'release_look',
    card: { type: 'release_look', id: 'k_rel', before: {}, after: { preset: 'storybook', kicker: 'Book one', card: { template: 'poster' } } },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // A series card (PUB-2): one free tap (Start issue 2); the next turn settles it.
  {
    type: 'next_issue',
    card: { type: 'next_issue', id: 'k_next', mode: 'start', n: 2 },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // A collection card (PUB-3): one free tap makes the collection; the next turn settles it.
  {
    type: 'collection',
    card: { type: 'collection', id: 'k_coll', stories: [{ projectId: 'p1', title: 'Dragon Days' }], wrapper: 'magazine', mastheads: ['Dragon Days & More'] },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // VIS-5: a panel redraw the Director started landed (its Change card); the next turn settles it.
  {
    type: 'change',
    card: { type: 'change', id: 'k_change', pageId: p1.id, panelIds: [p1.panels[0].id], path: 'p/new.png', parentPath: 'p/old.png' },
    fresh: 'live',
    tap: { after: [laterTurn()], expect: { state: 'settled', outcome: 'passed' } }
  },
  // Same hand: page 1 missed the drawings in Exactly; Keep going (the server stamps style.pilot 'kept') settles it.
  {
    type: 'style_check',
    card: { type: 'style_check', id: 'k_sc3', pageId: p1.id, rest: ['p_2'] },
    fresh: 'live',
    tap: { after: [laterTurn()], doc: { style: { ...base.style, pilot: { pageId: p1.id, verdict: 'kept', at: 5 } } }, expect: { state: 'settled', outcome: 'picked', picked: ['keep'] } }
  }
];

const docOf = (k: KindCase, conversation: Msg[], extra: Partial<ComicDoc> = {}): ComicDoc => ({ ...base, ...(k.doc || {}), ...extra, conversation });

describe('every card kind, from stored message sequences (Q-SETTLE)', () => {
  it('the table covers every card type the doc can store', () => {
    expect(KINDS.map((k) => k.type).sort()).toEqual(Object.keys(CARD_SETTLE_RULES).sort());
  });

  for (const k of KINDS) {
    describe(k.type, () => {
      const asked = [user('u0', 'Start'), reply('a1', [k.card])];

      it('stays as it is while it is the newest ask', () => {
        expect(settleIn(docOf(k, asked), k.card.id).state).toBe(k.fresh);
      });

      if (k.tap) {
        const tap = k.tap;
        it('(a) settles once the tap is stored, and stays settled after a reload', () => {
          const conv = [user('u0', 'Start'), reply('a1', [tap.card ?? k.card]), ...(tap.after || [])];
          const doc = docOf(k, conv, tap.doc);
          expect(settleIn(doc, k.card.id)).toMatchObject(tap.expect);
          expect(settleIn(reload(doc), k.card.id)).toEqual(settleIn(doc, k.card.id));
        });
      }

      it('(b) settles when the person types a new message instead, and stays settled after a reload', () => {
        const doc = docOf(k, [...asked, user('u1', 'Actually, make it rain first')]);
        expect(settleIn(doc, k.card.id).state).toBe('settled');
        expect(settleIn(reload(doc), k.card.id)).toEqual(settleIn(doc, k.card.id));
      });

      it('(c) settles when a later assistant turn starts with no user message, and stays settled after a reload', () => {
        const doc = docOf(k, [...asked, k.moves ?? laterTurn()]);
        expect(settleIn(doc, k.card.id).state).toBe('settled');
        // (d) The same stored doc read again agrees, and so does the index the pane builds.
        const again = reload(doc);
        expect(settleIn(again, k.card.id)).toEqual(settleIn(doc, k.card.id));
        expect(buildSettleIndex(again).get(settleKey('a1', k.card.id))).toEqual(settleIn(doc, k.card.id));
      });

      it('an info-only notice after it is not a new ask: nothing moves on', () => {
        expect(settleIn(docOf(k, [...asked, infoOnly()]), k.card.id).state).toBe(k.fresh);
      });
    });
  }
});

describe('what stays live on purpose', () => {
  it('a review stays open while its buttons are used; the next message or a newer review settles it to one line', () => {
    const card: Card = { type: 'review', id: 'k_rev', lines: ['changed:cover', 'changed:book', `qc:${p1.id}:f1`] };
    const asked = [user('u0', 'Review my comic'), reply('a1', [card])];
    const drawn = reply('a2', [{ type: 'renders', id: 'k_r9', targets: [{ kind: 'page', id: p1.id }], label: 'Panel 2 drawn again' }], 30);
    expect(settleIn({ ...base, conversation: [...asked, drawn, laterTurn()] }, 'k_rev')).toEqual({ state: 'live' });
    const over = { ...base, conversation: [...asked, drawn, user('u2', 'thanks')] };
    expect(settleIn(over, 'k_rev')).toEqual({ state: 'settled', outcome: 'passed' });
    expect(summaryOf(card, over, settleIn(over, 'k_rev'), DOLLARS)).toMatchObject({ text: 'Review · found 3 things', tone: 'quiet' });
    expect(summaryOf({ ...card, lines: [] }, over, settleIn(over, 'k_rev'), DOLLARS)).toMatchObject({ text: 'Review · nothing noted' });
    expect(settleIn({ ...base, conversation: [...asked, reply('a3', [{ type: 'review', id: 'k_rev3', lines: [] }], 40)] }, 'k_rev')).toEqual({ state: 'settled', outcome: 'newer' });
  });

  it('drawn looks stay open after later studio turns and a pick; the next message, the one being sent, new looks or drawing settle them', () => {
    const card: Card = { type: 'style_choice', id: 'k_sc' };
    const asked = [user('u0', 'show me page 1 in 4 looks'), reply('a1', [card])];
    const picked = { ...base, style: { ...base.style, status: 'locked' as const, name: 'Inky noir', chosen: true } };
    expect(settleIn({ ...picked, conversation: [...asked, laterTurn()] }, 'k_sc')).toEqual({ state: 'live' });
    // More small samples are drawing: the card they belong to replaces it when it arrives, not before.
    const looksAgain = reply('a2', [{ type: 'renders', id: 'k_lr', targets: [{ kind: 'style_option', id: 'so_9' }], label: 'Drawing 1 look' }], 30);
    expect(settleIn({ ...picked, conversation: [...asked, looksAgain] }, 'k_sc')).toEqual({ state: 'live' });
    expect(settleIn({ ...picked, conversation: [...asked, looksAgain, reply('a3', [{ type: 'style_choice', id: 'k_sc2' }], 40)] }, 'k_sc')).toEqual({ state: 'settled', outcome: 'newer' });
    // A run that was already going when the looks arrived is not "drawing starts".
    expect(settleIn({ ...picked, conversation: [...asked, drawingStarts('a_old', { runAt: 5 })] }, 'k_sc')).toEqual({ state: 'live' });
    const over = { ...picked, conversation: [...asked, drawingStarts()] };
    expect(settleIn(over, 'k_sc')).toEqual({ state: 'settled', outcome: 'passed' });
    expect(summaryOf(card, over, settleIn(over, 'k_sc'), DOLLARS)).toEqual({ text: 'Your book uses Inky noir', tone: 'done', link: { label: 'See the looks', client: { type: 'open_tab', tab: 'style' } } });
    const sending = { ...picked, conversation: asked };
    expect(buildSettleIndex(sending, { pending: { text: 'draw it', status: 'sending' } }).get(settleKey('a1', 'k_sc'))).toMatchObject({ state: 'settled' });
  });

  it('a picked free look keeps its card, marked, until the chat moves on; then it is one line', () => {
    const card: Card = { type: 'style_presets', id: 'k_sp', presetIds: ['noir-ink', 'retro-pop'], picked: 'noir-ink' };
    const asked = [user('u0', 'which look fits?'), reply('a1', [card])];
    expect(settleIn({ ...base, conversation: asked }, 'k_sp')).toEqual({ state: 'live' });
    const passed = { ...base, conversation: [...asked, user('u1', 'great, write the pages')] };
    expect(summaryOf(card, passed, settleIn(passed, 'k_sp'), DOLLARS)).toEqual({ text: 'You picked Noir ink', tone: 'done' });
  });

  it('a change to a drawn page waits for its answer after a later turn; Not now, or a newer proposal, settles it', () => {
    const later = [user('u1', 'make it rain'), laterTurn()];
    const doc = { ...base, conversation: [reply('a1', [proposal]), ...later] };
    expect(settleIn(doc, 'k_prop').state).toBe('live');
    const answered = { ...doc, settings: { ...base.settings, notes: { snoozed: { 'structure:k_prop': 'not_now' } } } };
    expect(settleIn(answered, 'k_prop')).toMatchObject({ state: 'settled', outcome: 'passed' });
    expect(summaryOf(proposal, answered, settleIn(answered, 'k_prop'), DOLLARS)).toMatchObject({ text: 'Not now · Swap panels 1 and 2 on page 1' });
    const newer = { ...doc, conversation: [...doc.conversation, reply('a9', [{ ...proposal, id: 'k_prop2' } as Card], 99)] };
    expect(settleIn(newer, 'k_prop').state).toBe('settled');
    // The page changed since: the proposal is about pages that are no longer there.
    const moved = { ...doc, pages: doc.pages.map((p) => (p.id === p1.id ? { ...p, panels: p.panels.slice(1) } : p)) };
    expect(settleIn(moved, 'k_prop').state).toBe('settled');
  });

  it('an open gate stays the one live approval after a typed reply or a later turn; it settles once it closes', () => {
    const card: Card = { type: 'gate', id: 'k_gate', gateId: 'g1' };
    const open = { ...base, gate: openGate };
    for (const after of [user('u1', 'make it rain'), laterTurn()]) {
      expect(settleIn({ ...open, conversation: [reply('a1', [card]), after] }, 'k_gate')).toEqual({ state: 'open' });
    }
    const closed = { ...base, gate: { ...openGate, status: 'declined' as const }, conversation: [reply('a1', [card])] };
    expect(settleIn(closed, 'k_gate')).toEqual({ state: 'settled', outcome: 'closed' });
  });

  it('a running render and a running publish stay live under a later turn', () => {
    const drawing = { ...base, pages: base.pages.map((p, i) => (i === 0 ? { ...p, render: { ...p.render, status: 'rendering' as const } } : p)) };
    const r: Card = { type: 'renders', id: 'k_r', targets: [{ kind: 'page', id: p1.id }], label: 'Drawing page 1' };
    expect(settleIn({ ...drawing, conversation: [reply('a1', [r]), laterTurn()] }, 'k_r')).toEqual({ state: 'live' });
    const pub: Card = { type: 'publish', id: 'k_pub', mode: 'publish', status: 'running' };
    expect(settleIn({ ...base, conversation: [reply('a1', [pub]), laterTurn()] }, 'k_pub')).toEqual({ state: 'live' });
  });
});

describe('options the turn moved past', () => {
  it('a question an action answered past settles, and a later typed answer that matches still picks it', () => {
    const conv = [user('u0', 'Start'), reply('a1', [look]), laterTurn()];
    const doc = { ...base, conversation: conv };
    expect(settleIn(doc, 'k_q')).toEqual({ state: 'settled', outcome: 'skipped', closed: 'work' });
    // The person types the answer anyway: it is the most recent unanswered question since their last message.
    const a = buildSettleIndex(doc, { pending: { text: 'Noir ink', status: 'sending' } }).get(settleKey('a1', 'k_q'));
    expect(a).toEqual({ state: 'settled', outcome: 'picked', pending: true, picked: ['c1'] });
  });

  it('nothing chosen: one quiet line says so and names the question; a choice keeps its one line', () => {
    const skipped = { ...base, conversation: [reply('a1', [look]), user('u1', 'never mind')] };
    const s = settleIn(skipped, 'k_q');
    expect(isHiddenSettle(look, s)).toBe(false);
    expect(summaryOf(look, skipped, s, DOLLARS)).toEqual({ text: 'You moved on', tone: 'quiet', about: look.question });
    const picked = { ...base, conversation: [reply('a1', [{ ...look, answered: ['c2'] }]), user('u1', 'Crayon')] };
    const ps = settleIn(picked, 'k_q');
    expect(isHiddenSettle(cardIn(picked, 'k_q'), ps)).toBe(false);
    expect(summaryOf(cardIn(picked, 'k_q'), picked, ps, DOLLARS)).toEqual({ text: 'You chose Crayon', tone: 'done', about: look.question });
  });

  it('suggested looks nobody picked disappear too; a picked look keeps its line', () => {
    const sp: Card = { type: 'style_presets', id: 'k_sp', presetIds: ['noir-ink', 'watercolor'] };
    const passed = { ...base, conversation: [reply('a1', [sp]), laterTurn()] };
    expect(isHiddenSettle(sp, settleIn(passed, 'k_sp'))).toBe(true);
    const picked = { ...base, conversation: [reply('a1', [{ ...sp, picked: 'noir-ink' } as Card]), laterTurn()] };
    expect(isHiddenSettle(cardIn(picked, 'k_sp'), settleIn(picked, 'k_sp'))).toBe(false);
  });

  it('only folded, unanswered questions and unpicked looks hide: every other settled card keeps its line', () => {
    const n: Card = { type: 'notice', id: 'k_n', tone: 'info', text: 'Saved.' };
    expect(isHiddenSettle(n, { state: 'settled', outcome: 'passed' })).toBe(false);
    expect(isHiddenSettle(look, { state: 'open' })).toBe(false);
    expect(isHiddenSettle({ type: 'breakdown', id: 'b', gateId: 'g' }, { state: 'settled', outcome: 'folded' })).toBe(true);
  });
});

/**
 * What background work posts on its own (Msg.runAt: when the work started): a render's outcome or late progress
 * message, a translation's result. jobs.ts RenderRun.message, i18n runTranslation, publish say().
 */
const jobMsg = (id: string, runAt: number, at: number, extra: Partial<Msg> = {}): Msg => ({
  id,
  role: 'assistant',
  text: '8 pages drawn.',
  at,
  runAt,
  cards: [{ type: 'notice', id: `${id}_n`, tone: 'success', text: '8 pages drawn.' }],
  nextSteps: [{ label: 'Read it', client: { type: 'open_reader' }, usd: 0 }],
  ...extra
});
const progressMsg = (id: string, at: number, extra: Partial<Msg> = {}): Msg => ({
  id,
  role: 'assistant',
  text: 'Drawing 8 pages (≈$0.40).',
  at,
  runAt: at,
  cards: [{ type: 'renders', id: `${id}_r`, targets: [{ kind: 'page', id: p1.id }], label: 'Drawing 8 pages' }],
  ...extra
});

describe('background work and a question asked while it ran (Q-SETTLE)', () => {
  it('a render started before the question finishes after it: the question is over, the queue goes on, a reload agrees', () => {
    // A UI run started at 1; the creator wrote at 2; the director asked at 3; the run's outcome lands at 4.
    const conv = [progressMsg('a_p', 1), user('u1', 'make the hero taller', 2), reply('a_q', [look], 3), jobMsg('a_done', 1, 4)];
    const doc = { ...base, conversation: conv };
    const over = { state: 'settled', outcome: 'skipped', closed: 'work' };
    expect(settleIn(doc, 'k_q')).toEqual(over);
    expect(isOpenQuestion(doc)).toBe(false);
    expect(settleIn(reload(doc), 'k_q')).toEqual(over);
    expect(buildSettleIndex(reload(doc)).get(settleKey('a_q', 'k_q'))).toEqual(over);
  });

  it("the director's own run (hosted in the reply that asks): the question is open while it draws and over once it is drawn", () => {
    // The run starts during the turn (2), the reply is committed when the turn ends (3), the outcome after it (4).
    const r: Card = { type: 'renders', id: 'k_r', targets: [{ kind: 'page', id: p1.id }], label: 'Drawing page 1' };
    const drawing = { ...base, conversation: [user('u0', 'draw page 1', 1), reply('a_q', [r, look], 3)] };
    expect(settleIn(drawing, 'k_q')).toEqual({ state: 'open' });
    expect(isOpenQuestion(drawing)).toBe(true);
    const doc = { ...drawing, conversation: [...drawing.conversation, jobMsg('a_done', 2, 4)] };
    expect(settleIn(doc, 'k_q')).toEqual({ state: 'settled', outcome: 'skipped', closed: 'work' });
    expect(isOpenQuestion(doc)).toBe(false);
  });

  it('suggested looks, a conflict, a pending publish and an outage card stay as they were while such work is under way', () => {
    const sp: Card = { type: 'style_presets', id: 'k_sp', presetIds: ['noir-ink', 'watercolor'] };
    const conflict: Card = { type: 'conflict', id: 'k_conf', items: [{ id: 'i1', where: { pageId: p1.id, label: 'page 1 · panel 1' }, mine: 'A', theirs: 'B', proposed: [] }] };
    const pub: Card = { type: 'publish', id: 'k_pub', mode: 'publish', status: 'pending' };
    const out: Card = { type: 'model_outage', id: 'k_out', modelId: 'nano-banana', options: [{ kind: 'wait_and_retry' }] as never };
    // The late progress message of a run the turn started (jobs.ts startProgress, not hostable) lands below the reply.
    const late = { ...progressMsg('a_late', 4), runAt: 2 };
    for (const [card, state] of [[sp, 'live'], [conflict, 'open'], [pub, 'live'], [out, 'live']] as const) {
      const doc = { ...base, conversation: [user('u0', 'go', 1), reply('a1', [card], 3), late] };
      expect(settleIn(doc, card.id), card.type).toEqual({ state });
      expect(isHiddenSettle(card, settleIn(doc, card.id)), card.type).toBe(false);
    }
  });

  it("the creator's own tap after the question still moves past it: its progress, and its result rewritten in place", () => {
    const asked = [user('u0', 'Start', 1), reply('a_q', [look], 3)];
    const progress = { ...base, conversation: [...asked, progressMsg('a_p', 5)] };
    expect(settleIn(progress, 'k_q')).toEqual({ state: 'settled', outcome: 'skipped', closed: 'acted' });
    expect(isOpenQuestion(progress)).toBe(false);
    const result = { ...base, conversation: [...asked, jobMsg('a_p', 5, 5)] };
    expect(settleIn(result, 'k_q')).toEqual({ state: 'settled', outcome: 'skipped', closed: 'work' });
    expect(settleIn(reload(result), 'k_q')).toEqual(settleIn(result, 'k_q'));
  });

  it('background work that asks something new moves the chat on like any turn', () => {
    const ask: Card = { type: 'options', id: 'k_q2', question: 'Redraw page 3?', choices: [{ id: 'y', label: 'Yes' }] };
    const doc = { ...base, conversation: [user('u0', 'go', 1), reply('a_q', [look], 3), jobMsg('a_done', 2, 4, { cards: [ask] })] };
    expect(settleIn(doc, 'k_q')).toEqual({ state: 'settled', outcome: 'skipped', closed: 'newer' });
    expect(settleIn(doc, 'k_q2')).toEqual({ state: 'open' });
    expect(isOpenQuestion(doc)).toBe(true);
  });

  it('a later user message still settles the question, outcome or not', () => {
    const doc = { ...base, conversation: [user('u0', 'go', 1), reply('a_q', [look], 3), jobMsg('a_done', 2, 4), user('u1', 'never mind', 5)] };
    expect(settleIn(doc, 'k_q')).toMatchObject({ state: 'settled', outcome: 'skipped' });
  });

  it('movesOn weighs a background message against the card it would pass', () => {
    const done = jobMsg('a_done', 2, 4);
    expect(movesOn(done)).toBe(true);
    expect(movesOn(done, { at: 3 })).toBe(false);
    expect(movesOn(done, { at: 2 })).toBe(true);
    expect(movesOn(done, { at: 1 })).toBe(true);
    expect(movesOn(laterTurn(), { at: 99 })).toBe(true);
    expect(carriesAsk(done)).toBe(false);
    expect(carriesAsk(reply('a', [look]))).toBe(true);
    expect(carriesAsk(reply('a', [{ type: 'options', id: 'o', question: 'Say more?', choices: [] }]))).toBe(false);
  });
});

describe("the server's answer rule (passedBy 'user': the director's history)", () => {
  it('a question only assistant turns followed is still open there; a user message passes it', () => {
    const conv = [user('u0', 'Start', 1), reply('a_q', [look], 3), laterTurn()];
    const doc = { ...base, conversation: conv };
    expect(cardSettle(doc, 1, look)).toEqual({ state: 'settled', outcome: 'skipped', closed: 'work' });
    expect(cardSettle(doc, 1, look, { passedBy: 'user' })).toEqual({ state: 'open' });
    const typed = { ...base, conversation: [...conv, user('u1', 'never mind', 40)] };
    expect(cardSettle(typed, 1, look, { passedBy: 'user' })).toEqual({ state: 'settled', outcome: 'skipped', closed: 'sent' });
  });
});

describe('movesOn', () => {
  it('a user message and a new assistant turn move on; an info-only notice and an empty message do not', () => {
    expect(movesOn(user('u', 'hi'))).toBe(true);
    expect(movesOn(laterTurn())).toBe(true);
    expect(movesOn(reply('a', [{ type: 'renders', id: 'r', targets: [], label: 'x' }]))).toBe(true);
    expect(movesOn(reply('a', [{ type: 'notice', id: 'n', tone: 'warn', text: 'x', fixes: [{ label: 'Fix', free: true, action: { type: 'patch', ops: [] } }] }]))).toBe(true);
    expect(movesOn(infoOnly())).toBe(false);
    expect(movesOn({ id: 'e', role: 'assistant', text: '', at: 1 })).toBe(false);
    expect(movesOn(undefined)).toBe(false);
  });
});

describe('the queue holds on the newest question', () => {
  it('an info-only notice after an open question still holds the queue', () => {
    const doc = { ...base, conversation: [user('u0', 'Start'), reply('a1', [look]), infoOnly()] };
    expect(isOpenQuestion(doc)).toBe(true);
    expect(isOpenQuestion({ ...doc, conversation: [...doc.conversation, laterTurn()] })).toBe(false);
  });
});

describe('guard: every card type has a settle rule', () => {
  // CARD_SETTLE_RULES is a Record over Card['type'] and settleWith's switch ends in a `never` check, so a new card type
  // does not compile without a rule in both; the KINDS table above must then run it through (a)-(d).

  /** Each card that declares `staysLive`, in the state that keeps it live, after a typed reply and a later turn. */
  const STAYS_LIVE: Record<string, { card: Card; doc?: Partial<ComicDoc>; opts?: Parameters<typeof cardSettle>[3]; plain?: Card }> = {
    gate: { card: { type: 'gate', id: 'k_gate', gateId: 'g1' }, doc: { gate: openGate } },
    publish: { card: { type: 'publish', id: 'k_pub', mode: 'publish', status: 'running' }, plain: { type: 'publish', id: 'k_pub', mode: 'publish', status: 'pending' } },
    breakdown: { card: { type: 'breakdown', id: 'k_bd', view: 'plan', gateId: 'g1' } as Card, doc: { gate: openGate } },
    renders: {
      card: { type: 'renders', id: 'k_r', targets: [{ kind: 'page', id: p1.id }], label: 'Drawing page 1' },
      doc: { pages: base.pages.map((p, i) => (i === 0 ? { ...p, render: { ...p.render, status: 'rendering' as const } } : p)) }
    },
    translation: { card: { type: 'translation', id: 'k_tr', languages: ['te'] }, opts: { working: true } },
    model_outage: {
      card: { type: 'model_outage', id: 'k_out', modelId: 'nano-banana', options: [{ kind: 'wait_and_retry' }] as never, blockedAction: { type: 'render_cover' }, wait: { state: 'waiting', runAt: 5 } },
      plain: { type: 'model_outage', id: 'k_out', modelId: 'nano-banana', options: [{ kind: 'wait_and_retry' }] as never, blockedAction: { type: 'render_cover' }, wait: { state: 'started', runAt: 5, at: 9 } }
    },
    work_plan: { card: workPlanCard, doc: { workPlan: workPlan('running') } },
    structure_change: { card: proposal, plain: { ...proposal, state: 'done' } as Card },
    style_check: { card: { type: 'style_check', id: 'k_sc3', pageId: p1.id }, doc: { style: { ...base.style, pilot: { pageId: p1.id, verdict: 'miss', at: 5 } } } }
  };

  it('every rule that says it stays live does, and only those', () => {
    const declared = Object.entries(CARD_SETTLE_RULES).filter(([, r]) => r.staysLive !== undefined).map(([t]) => t).sort();
    expect(Object.keys(STAYS_LIVE).sort()).toEqual(declared);
    for (const [type, c] of Object.entries(STAYS_LIVE)) {
      for (const after of [user('u1', 'make it rain'), laterTurn()]) {
        const doc = { ...base, ...(c.doc || {}), conversation: [reply('a1', [c.card]), after] };
        expect(['open', 'live'], `${type} after ${after.role}`).toContain(cardSettle(doc, 0, c.card, c.opts).state);
        // Without the condition that keeps it, it settles like any card the chat moved past.
        const plain = c.plain ?? c.card;
        expect(cardSettle({ ...base, conversation: [reply('a1', [plain]), after] }, 0, plain).state, `${type} plain`).toBe('settled');
      }
    }
  });

  it('every rule says what the card offers and, where it stays live, why', () => {
    for (const [type, rule] of Object.entries(CARD_SETTLE_RULES)) {
      expect(['question', 'approval', 'view', 'status'], type).toContain(rule.kind);
      expect(rule.settles.length, type).toBeGreaterThan(5);
      if (rule.staysLive !== undefined) expect(rule.staysLive.length, type).toBeGreaterThan(10);
    }
  });

  it('an empty doc never throws', () => {
    expect(buildSettleIndex(createEmptyDoc('p', 'T', 1)).size).toBe(0);
  });
});

// fx-draft: the chat's offer to draft the whole comic reads its answer, and an unanswered one passed by disappears.
describe('draft_offer', () => {
  const offer = (answer?: 'draft' | 'not_now'): Card => ({ type: 'draft_offer', id: 'k_off', idea: 'A fox.', ...(answer ? { answer } : {}) });
  const settled = (card: Card, after: Msg[] = []) => {
    const doc = { ...base, conversation: [user('u0', 'U decide'), reply('a1', [card]), ...after] };
    const settle = settleIn(doc, 'k_off');
    return { settle, summary: summaryOf(card, doc, settle, DOLLARS), hidden: isHiddenSettle(card, settle) };
  };
  it('asks while it is the newest ask, and counts as an ask', () => {
    expect(settled(offer()).settle.state).toBe('open');
    expect(carriesAsk(reply('a1', [offer()]))).toBe(true);
  });
  it('reads the answer once stamped', () => {
    expect(settled(offer('draft')).summary?.text).toBe('You asked the Director for a full draft');
    expect(settled(offer('not_now')).summary?.text).toBe('Not now');
  });
  it('disappears when the chat moved past it unanswered', () => {
    const passed = settled(offer(), [user('u1', 'cat')]);
    expect(passed.settle).toMatchObject({ state: 'settled', outcome: 'skipped' });
    expect(passed.hidden).toBe(true);
  });
});

// ag-plan: a plan of work's card is an approval while offered, the live stepper while it runs or is paused, and one
// settled line once replaced, declined or done.
describe('work_plan', () => {
  const at = (doc: Partial<ComicDoc>, card: Card = workPlanCard, after: Msg[] = []) => {
    const full = { ...base, ...doc, conversation: [user('u0', 'Make the whole comic'), reply('a1', [card]), ...after] };
    const settle = settleIn(full, 'k_wp');
    return { settle, summary: summaryOf(card, full, settle, DOLLARS) };
  };
  it('offered: its Approve is open, and the message counts as an ask', () => {
    expect(at({ workPlan: workPlan('proposed') }).settle.state).toBe('open');
    expect(at({ workPlan: workPlan('proposed') }, workPlanCard, [laterTurn()]).settle.state).toBe('open');
    expect(carriesAsk(reply('a1', [workPlanCard]))).toBe(true);
  });
  it('running or paused: live under a later turn', () => {
    expect(at({ workPlan: workPlan('paused') }, workPlanCard, [laterTurn()]).settle.state).toBe('live');
  });
  it('replaced by a fresh plan, declined or done: one settled line', () => {
    expect(at({ workPlan: { ...workPlan('proposed'), id: 'wp2' } }).summary?.text).toBe('A newer price replaced this one');
    expect(at({ workPlan: workPlan('declined') }).summary?.text).toBe('Your book · not now');
    expect(at({ workPlan: workPlan('done') }).summary?.text).toBe('Done · 2 steps');
    expect(at({ workPlan: workPlan('proposed') }, { ...workPlanCard, closed: 'replaced' } as Card).summary?.text).toBe('A newer price replaced this one');
  });
  it('a paused plan ended with End plan: "ended", never "not now" (what it made is kept)', () => {
    const ended = { ...workPlanCard, closed: 'ended' } as Card;
    expect(at({ workPlan: workPlan('declined') }, ended).summary).toEqual({ text: 'Stopped here. What is drawn is kept.', tone: 'quiet' });
    expect(at({ workPlan: workPlan('declined') }, ended).settle.state).toBe('settled');
  });
});

// fn-premiere: "While it draws" is a live view while the pages draw; Skip, a newer card, the premiere or moving on
// settles it, and its one line says what the book has now (read from the doc, so an Undo shows too). Never a price.
describe('finishing', () => {
  const card: Card = { type: 'finishing', id: 'k_fin', titles: ['The Kite That Flew Away', 'Up, Up and Gone'], blurb: 'A kite, a storm, a friend.' };
  const at = (doc: Partial<ComicDoc>, c: Card = card, after: Msg[] = []) => {
    const full = { ...base, ...doc, conversation: [user('u0', 'Draw it'), reply('a1', [c]), ...after] };
    const settle = settleIn(full, 'k_fin');
    return { settle, summary: summaryOf(c, full, settle, DOLLARS), hidden: isHiddenSettle(c, settle) };
  };
  it('is a live view, never an ask that holds the queue', () => {
    expect(at({}).settle.state).toBe('live');
    expect(carriesAsk(reply('a1', [card]))).toBe(false);
    expect(isOpenQuestion({ ...base, conversation: [user('u0', 'Draw it'), reply('a1', [card])] })).toBe(false);
  });
  it('Skip settles it at once, with a quiet line that still points at the book settings', () => {
    const skipped = at({}, { ...card, skipped: true } as Card);
    expect(skipped.settle).toMatchObject({ state: 'settled', outcome: 'skipped' });
    expect(skipped.hidden).toBe(false);
    expect(skipped.summary).toMatchObject({ text: 'Finishing touches · skipped', tone: 'quiet', link: { client: { type: 'open_tab', tab: 'pages' } } });
    // Done (the same stamp, once something was picked) lists what the book has.
    const done = at({ book: { ...DEFAULT_BOOK, ...base.book, titlePage: true } }, { ...card, skipped: true } as Card);
    expect(done.settle).toMatchObject({ state: 'settled', outcome: 'skipped' });
    expect(done.summary).toMatchObject({ text: 'Finishing touches · title page', tone: 'done' });
  });
  // A cast whose lead has a drawn sheet of known size: the Meet the cast page is in the book.
  const sized = base.cast.map((c, i) => (i === 0 && c.sheet.asset ? { ...c, sheet: { ...c.sheet, asset: { ...c.sheet.asset, w: 1536, h: 1024 } } } : c));
  it('the premiere settles it; its line lists what the book has, the title only when it is one of the ideas', () => {
    const book = { ...DEFAULT_BOOK, ...base.book, titlePage: true, endPage: true, backCover: 'auto' as const, castPage: true, premieredAt: 5 };
    const done = at({ book, cast: sized, brief: { ...base.brief, title: 'Up, Up and Gone' }, reader: { ...DEFAULT_READER, ...base.reader, dedication: 'For Grandma' } });
    expect(done.settle).toMatchObject({ state: 'settled', outcome: 'done' });
    expect(done.summary?.text).toBe('Finishing touches · “Up, Up and Gone” · title page · Meet the cast · The End · back cover · a dedication');
    expect(done.summary?.text).not.toMatch(/\$|¢/);
    expect(outcomeForModel(card, { ...base, book } as ComicDoc, done.settle)).toBe('the book premiered');
  });
  it('Meet the cast is listed only when the page is in the book (switched on and someone has a sheet to show)', () => {
    const book = { ...DEFAULT_BOOK, ...base.book, castPage: true };
    expect(finishingPicks(card, { ...base, book })).not.toContain('Meet the cast');
    expect(finishingPicks(card, { ...base, book, cast: sized })).toContain('Meet the cast');
  });
  it('the Director reads Done as what the book has, and a bare Skip as a skip', () => {
    const closed = { ...card, skipped: true } as Card;
    const picked = { ...base, book: { ...DEFAULT_BOOK, ...base.book, titlePage: true, castPage: true }, cast: sized, brief: { ...base.brief, title: 'Up, Up and Gone' } } as ComicDoc;
    const settle = at(picked, closed).settle;
    expect(outcomeForModel(closed, picked, settle)).toBe('done: “Up, Up and Gone”, title page, Meet the cast');
    const none = { ...base, book: { ...DEFAULT_BOOK, ...base.book, titlePage: false, endPage: false, backCover: 'none' as const }, reader: { ...DEFAULT_READER } } as ComicDoc;
    expect(outcomeForModel(closed, none, at(none, closed).settle)).toBe('skipped: no finishing touches now');
  });
  it('a newer card replaces it; moving on with nothing picked says so', () => {
    expect(at({}, card, [reply('a2', [{ ...card, id: 'k_fin2' } as Card], 30)]).settle).toMatchObject({ state: 'settled', outcome: 'newer' });
    const passed = at({ book: { ...DEFAULT_BOOK, ...base.book, titlePage: false, endPage: false, backCover: 'none' } }, card, [user('u1', 'Make page 2 brighter')]);
    expect(passed.summary).toMatchObject({ text: 'Finishing touches · none yet', tone: 'quiet' });
  });
});

// Same hand (STY-3): page 1 drawn again closer and passing leaves Keep going while the rest waits; End plan closes it.
describe('style_check after Redraw page 1 closer, and after End plan', () => {
  const p2 = base.pages[1];
  const card: Card = { type: 'style_check', id: 'k_sc', pageId: p1.id, rest: [p2.id], at: 5 };
  const docWith = (verdict: 'pass' | 'miss', extra: Partial<ComicDoc> = {}, c: Card = card): ComicDoc => ({
    ...base,
    style: { ...base.style, pilot: { pageId: p1.id, verdict, at: 6 } },
    ...extra,
    conversation: [user('u0', 'Draw it'), reply('a1', [c]), laterTurn()]
  });
  const drawnP2 = (at: number) => base.pages.map((p) => (p.id === p2.id ? { ...p, render: { status: 'ready' as const, history: [], asset: { path: 'u/x/p/p/img/p2.png', source: 'generated' as const, at } } } : p));

  it('page 1 passing with the rest still waiting stays open, whatever the chat says next; once drawn it is done', () => {
    const waiting = docWith('pass');
    expect(settleIn(waiting, 'k_sc').state).toBe('open');
    expect(settleIn(reload(waiting), 'k_sc').state).toBe('open');
    // A page drawn before the run stopped still waits (a new take stays one take only after the card).
    expect(settleIn(docWith('pass', { pages: drawnP2(4) }), 'k_sc').state).toBe('open');
    const drawn = docWith('pass', { pages: drawnP2(9) });
    const settle = settleIn(drawn, 'k_sc');
    expect(settle).toMatchObject({ state: 'settled', outcome: 'done' });
    expect(summaryOf(card, drawn, settle, DOLLARS)).toMatchObject({ text: 'Style check · page 1 now matches your drawings', tone: 'done' });
    // Nothing waiting from the start: done at once.
    const none: Card = { type: 'style_check', id: 'k_sc', pageId: p1.id, at: 5 };
    expect(settleIn(docWith('pass', {}, none), 'k_sc')).toMatchObject({ state: 'settled', outcome: 'done' });
  });

  it('End plan closes the card of a plan’s paused run; a paused plan keeps it open', () => {
    const planned: Card = { ...card, planId: 'wp1' } as Card;
    const ended = docWith('miss', { workPlan: workPlan('declined') }, planned);
    const settle = settleIn(ended, 'k_sc');
    expect(settle).toMatchObject({ state: 'settled', outcome: 'closed' });
    expect(summaryOf(planned, ended, settle, DOLLARS)).toMatchObject({ text: 'Style check · closed when the plan of work ended', tone: 'quiet' });
    expect(outcomeForModel(planned, ended, settle)).toMatch(/ended the plan of work/);
    expect(settleIn(docWith('miss', { workPlan: workPlan('paused') }, planned), 'k_sc').state).toBe('open');
    // A run that was no plan's row is never closed by a plan.
    expect(settleIn(docWith('miss', { workPlan: workPlan('declined') }), 'k_sc').state).toBe('open');
    // Page 1 passing once the plan ended: nothing more runs from it.
    expect(settleIn(docWith('pass', { workPlan: workPlan('declined') }, planned), 'k_sc')).toMatchObject({ state: 'settled', outcome: 'done' });
  });
});
