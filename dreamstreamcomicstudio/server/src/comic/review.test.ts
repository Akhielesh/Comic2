// "What is wrong with my comic?" in the chat: the free answer and the card under a complaint. Synthetic comics only.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hashString, newId, normalizeDoc, pageSpecHash, type Card, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { bookReview, linesOnCard } from '../../../shared/comic/bookReview.js';
import { DEFAULT_CAPS } from '../../../shared/comic/capabilities.js';
import type { SpendAction } from '../../../shared/comic/ops.js';
import type { ReviewCard } from '../../../shared/comic/review/card.js';
import { conversationForDirector, runDirectorTurn } from './director.js';
import { sixPageDrawnDoc } from './golden/fixtures.js';
import { estimateSpendAction } from './jobs.js';
import { registryPriceBook } from './models/index.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type ScriptStep } from './orchestrator.fakes.js';
import { answerWithReview, complaintLine, complaintNote, complaintOf, reviewText } from './review.js';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

const AT = 1_700_000_000_000;
const PRICES = registryPriceBook();
const MONEY = { byok: false, prices: PRICES };
const ASKS = ['Review my comic', 'any problems with my comic?', "what's wrong with my comic?"];

type Finding = { id: string; panel: number; severity: 'minor' | 'major'; note: string; dismissed?: boolean };
/** A finished comic, every page checked; `notes` are what the checks wrote. */
const finished = (notes: Record<number, Finding[]> = {}): ComicDoc => {
  const doc = sixPageDrawnDoc();
  for (const p of doc.pages) {
    p.render = { ...p.render, specHash: pageSpecHash(doc, p), qc: { score: 0.9, issues: [], checkedAt: AT, findings: (notes[p.n] ?? []).map((f) => ({ ...f, kind: 'identity' as const })) } } as Page['render'];
  }
  return doc;
};
const lantern: Finding = { id: 'f1', panel: 1, severity: 'major', note: 'the parcel is in the wrong hand' };
const flat: Finding = { id: 'f2', panel: 0, severity: 'minor', note: 'The sky is a little flat' };
const reviewOf = (cards: readonly Card[] | undefined): ReviewCard | undefined => cards?.find((c): c is ReviewCard => c.type === 'review');

describe('the free answer', () => {
  it.each(ASKS)('%s: the card, no model call, no spend', async (text) => {
    const session = newSession(finished({ 2: [lantern], 5: [flat] }));
    const ctx = testContext(session, { llm: scriptedLlm({ director: [new Error('no model here')] }) });
    expect(answerWithReview(ctx, text, MONEY)).toBe(true);
    await ctx.settled();
    const [user, reply] = session.doc.conversation.slice(-2);
    expect(user).toMatchObject({ role: 'user', text });
    const card = reviewOf(reply.cards)!;
    expect(card.lines).toEqual(bookReview(session.doc).lines.map((l) => l.key));
    expect(reply.text).toBe(`I went through your 6 pages. ${card.lines.length} things to look at.`);
    expect(JSON.stringify(card)).not.toContain('parcel');
    expect(ctx.llmFake.calls).toHaveLength(0);
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(ctx.billingFake.reserves).toHaveLength(0);
    expect(session.doc.spend.entries).toHaveLength(finished().spend.entries.length);
  });

  it('the number in the words is the number of lines on the card, also for one', () => {
    for (const notes of [{ 2: [lantern] }, { 1: [lantern], 2: [lantern], 3: [lantern, flat] }]) {
      const session = newSession(finished(notes));
      answerWithReview(testContext(session), 'Review my comic', MONEY);
      const reply = session.doc.conversation.at(-1)!;
      const said = Number(/(\d+) things? to look at/.exec(reply.text)?.[1]);
      expect(said).toBe(reviewOf(reply.cards)!.lines.length);
      expect(said).toBe(linesOnCard(reviewOf(reply.cards)!, bookReview(session.doc)).length);
      expect(said).toBeGreaterThan(0);
    }
  });

  it('nothing noted: says so honestly, with one page to look at', () => {
    const doc = finished();
    const quiet = { ...bookReview(doc), lines: [] };
    expect(reviewText(quiet)).toBe('My checks found nothing to fix. They are the notes made when each page was drawn; I did not look at the pictures again.');
    // As the person gets it.
    const session = newSession(doc);
    const lines = bookReview(session.doc).lines.length;
    answerWithReview(testContext(session), 'Review my comic', MONEY);
    const reply = session.doc.conversation.at(-1)!;
    expect(lines).toBe(0);
    expect(reply.text).toBe(reviewText(quiet));
    expect(reply.cards).toBeUndefined();
    expect(reply.nextSteps).toEqual([{ label: 'Look closer at page 1', say: 'Look closer at page 1 and tell me what you see.' }]);
  });

  it('never says more than the checks can know', () => {
    const none = { lines: [], aside: [], drawn: 3, pages: 3, unchecked: [] };
    expect(reviewText({ ...none, drawn: 2 })).toContain('nothing to fix on the 2 pages drawn so far.');
    expect(reviewText({ ...none, unchecked: [2] })).toContain('Page 2 has no check of its own');
    expect(reviewText({ ...none, unchecked: [1, 2, 3] })).toBe("None of your 3 pages has a check of its own, so I can't tell from here what is wrong. I can look at one page at a time.");
    expect(reviewText({ ...none, drawn: 1, pages: 1, unchecked: [1] })).toContain('Your page has no check of its own');
    expect(reviewText({ ...none, drawn: 1, pages: 1 })).toContain('I did not look at the picture again.');
    for (const r of [none, { ...none, unchecked: [2] }, { ...none, unchecked: [1, 2, 3] }]) expect(reviewText(r)).not.toMatch(/looked at your/);
  });

  it('what was set aside was found: never "nothing to fix" over it', () => {
    const say = (notes: Record<number, Finding[]>) => {
      const session = newSession(finished(notes));
      answerWithReview(testContext(session), 'Review my comic', MONEY);
      return session.doc.conversation.at(-1)!.text;
    };
    const off = { ...lantern, dismissed: true };
    expect(say({ 2: [off] })).toBe('My checks noted 1 thing, now set aside, and nothing else. They are the notes made when each page was drawn; I did not look at the pictures again.');
    expect(say({ 2: [off], 3: [off] })).toMatch(/^My checks noted 2 things, now set aside, and nothing else\./);
    expect(say({ 2: [off], 3: [lantern] })).toBe('I went through your 6 pages. 1 thing to look at.');
  });

  it('a list over pages that were never checked says so', () => {
    const doc = finished();
    for (const p of doc.pages) p.render = { ...p.render, qc: undefined } as Page['render'];
    doc.pages[1].panels[0].action = 'They walk away over the wet roof';
    const session = newSession(doc);
    answerWithReview(testContext(session), 'Review my comic', MONEY);
    expect(session.doc.conversation.at(-1)!.text).toBe("I went through your 6 pages. 1 thing to look at. None of these pages has a check of its own, so I can't speak for the drawings.");
  });

  it('no page drawn yet: the Director answers', () => {
    const session = newSession(plannedDoc());
    const before = session.doc;
    for (const text of ASKS) expect(answerWithReview(testContext(session), text, MONEY)).toBe(false);
    expect(session.doc).toBe(before);
  });

  it('anything else is not its to answer', () => {
    const session = newSession(finished());
    for (const text of ['the faces look weird', 'review page 3', 'draw page 3', 'What would you change?']) expect(answerWithReview(testContext(session), text, MONEY)).toBe(false);
  });

  it('an open approval and a page that is drawing stay exactly as they are', () => {
    const doc = finished({ 2: [lantern] });
    doc.gate = { id: 'g1', status: 'open', title: 'Redraw page 1?', items: [], createdAt: AT, action: { type: 'render_pages', pageIds: [doc.pages[0].id] } } as unknown as ComicDoc['gate'];
    doc.pages[5].render = { status: 'rendering' } as Page['render'];
    const session = newSession(doc);
    const gate = structuredClone(session.doc.gate);
    expect(answerWithReview(testContext(session), 'Review my comic', MONEY)).toBe(true);
    expect(session.doc.gate).toEqual(gate);
    expect(session.doc.pages[5].render.status).toBe('rendering');
    expect(session.doc.conversation.at(-1)!.text).toMatch(/^I went through the 5 pages drawn so far\. /);
  });

  it('a young person reads everyday words, and nobody reads a price', () => {
    const doc = finished({ 2: [lantern] });
    const session = newSession({ ...doc, settings: { ...doc.settings, voice: 'young' } } as unknown as ComicDoc);
    answerWithReview(testContext(session), 'Review my comic', MONEY);
    expect(session.doc.conversation.at(-1)!.text).not.toMatch(/panel|render|\$/i);
  });
});

describe('the step under the card', () => {
  const ask = (doc: ComicDoc, byok = false) => {
    const session = newSession(doc);
    const ctx = testContext(session);
    expect(answerWithReview(ctx, 'Review my comic', { ...MONEY, byok })).toBe(true);
    // Reading the answer starts nothing and costs nothing; the figure on the chip is what its tap bills.
    expect(ctx.imagesFake.calls).toHaveLength(0);
    expect(session.doc.gate).toBeFalsy();
    const reply = session.doc.conversation.at(-1)!;
    for (const s of reply.nextSteps ?? []) {
      if (s.action) expect(s.usd, s.label).toBe(estimateSpendAction(session.doc, s.action as SpendAction, byok, PRICES).usd);
    }
    return reply;
  };
  const names = (doc: ComicDoc, byok?: boolean) => (ask(doc, byok).nextSteps ?? []).map((s) => s.label);
  const changePage = (doc: ComicDoc, n: number) => {
    doc.pages[n - 1].panels[0].action = 'They walk away over the wet roof';
    return doc;
  };

  it.each([false, true])('pages changed: Redraw the changed pages with its price, then Read it (own key: %s)', (byok) => {
    const doc = changePage(changePage(finished({ 5: [lantern] }), 2), 3);
    const { nextSteps } = ask(doc, byok);
    expect(nextSteps).toMatchObject([
      { label: 'Redraw the changed pages', action: { type: 'render_pages', quotedUsd: nextSteps![0].usd } },
      { label: 'Read it', client: { type: 'open_reader' } }
    ]);
    expect(nextSteps![0].usd).toBeGreaterThan(0);
  });

  it('faults only: the most serious page, not the first one', () => {
    expect(names(finished({ 2: [flat], 5: [lantern] }))).toEqual(['Redraw page 5', 'Read it']);
    expect(names(finished({ 3: [flat] }))).toEqual(['Redraw page 3', 'Read it']);
  });

  it('a note that was set aside is never what the price is for', () => {
    expect(names(finished({ 2: [{ ...lantern, dismissed: true }], 5: [flat] }))).toEqual(['Redraw page 5', 'Read it']);
  });

  it('nothing noted: no price, only the free look at one page', () => {
    expect(names(finished())).toEqual(['Look closer at page 1']);
  });

  it('while a drawing runs, or a book waits for its Approve: no price', () => {
    const drawing = changePage(finished({ 2: [lantern] }), 3);
    drawing.pages[5].render = { ...drawing.pages[5].render, status: 'rendering' };
    expect(names(drawing)).toEqual([]);
    const offered = finished({ 2: [lantern] });
    offered.pages[5].render = { ...offered.pages[5].render, status: 'pending', asset: undefined } as unknown as Page['render'];
    offered.workPlan = { id: 'wp1', kind: 'book', status: 'proposed', createdAt: AT, steps: [{ id: 's1', kind: 'pages', status: 'todo', count: 1, usd: 0.1 }] } as unknown as ComicDoc['workPlan'];
    expect(names(offered)).toEqual(['See your book']);
  });
});

describe('a complaint', () => {
  const turn = async (doc: ComicDoc, text: string, steps: ScriptStep[], caps = DEFAULT_CAPS, focus?: { pageId: string }) => {
    const session = newSession(doc);
    const ctx = testContext(session, { llm: scriptedLlm({ director: steps }), caps });
    await runDirectorTurn(ctx, { text, attachments: [], ...(focus ? { focus } : {}) } as never);
    await ctx.settled();
    return { session, ctx, reply: session.doc.conversation.at(-1)! };
  };

  it.each([
    ['the faces look weird', [{ text: 'The faces look off to you.' }]],
    ['it looks random', [{ text: '' }]],
    ['the drawing style keeps changing from page to page', [new Error('down')]]
  ] as [string, ScriptStep[]][])('"%s" on a finished book always carries the card', async (text, steps) => {
    const { reply, ctx, session } = await turn(finished({ 2: [lantern] }), text, steps);
    expect(reviewOf(reply.cards)?.lines).toEqual(bookReview(session.doc).lines.map((l) => l.key));
    expect(reply.text.length).toBeGreaterThan(10);
    expect(reply.noticed).toBeUndefined();
    expect(ctx.imagesFake.calls).toHaveLength(0);
  });

  it('the model hears what the checks noted, that it has not looked, and to say one fix', async () => {
    const { ctx } = await turn(finished({ 2: [lantern] }), 'the faces look weird', [{ text: 'The faces look off to you.' }]);
    const said = JSON.stringify(ctx.llmFake.calls[0].messages);
    expect(said).toContain('COMPLAINT NOTE');
    expect(said).toContain('page 2: Panel 1: the parcel is in the wrong hand');
    expect(said).not.toContain('NOTICED');
  });

  it('about one page: that page alone, and an empty card when the checks have nothing there', async () => {
    const doc = finished({ 2: [lantern], 5: [flat] });
    const page = (n: number) => doc.pages.find((p) => p.n === n)!.id;
    const two = await turn(doc, 'page 2 is all wrong', [{ text: 'Page 2 reads wrong to you.' }]);
    expect(reviewOf(two.reply.cards)).toMatchObject({ about: [page(2)], lines: [`qc:${page(2)}:f1`] });
    const three = await turn(finished({ 2: [lantern] }), 'page 3 is all wrong', [{ text: 'Page 3 reads wrong to you.' }]);
    expect(reviewOf(three.reply.cards)).toMatchObject({ about: [page(3)], lines: [] });
    const open = await turn(finished({ 2: [lantern] }), 'this is not right', [{ text: 'I hear you.' }], DEFAULT_CAPS, { pageId: page(4) });
    expect(reviewOf(open.reply.cards)).toMatchObject({ about: [page(4)], lines: [] });
  });

  it('ends on the fix with its price: the page it names, checked or not, and nothing is drawn or asked by the words', async () => {
    const doc = finished({ 2: [lantern] });
    for (const [text, n] of [['page 4 looks wrong', 4], ['page 2 is all wrong', 2]] as const) {
      const { reply, ctx, session } = await turn(structuredClone(doc), text, [{ text: 'It looks off to you.' }]);
      const page = session.doc.pages.find((p) => p.n === n)!;
      const action: SpendAction = { type: 'render_pages', pageIds: [page.id], force: true };
      const { usd } = estimateSpendAction(session.doc, action, false, PRICES);
      expect(reply.nextSteps).toEqual([{ label: `Redraw page ${n}`, action: { ...action, quotedUsd: usd }, usd }, { label: 'Read it', client: { type: 'open_reader' } }]);
      expect(ctx.imagesFake.calls).toHaveLength(0);
      expect(session.doc.gate).toBeFalsy();
    }
    const cover = await turn(structuredClone(doc), 'the cover looks wrong', [{ text: 'The cover looks off to you.' }]);
    expect(cover.reply.nextSteps?.map((s) => s.label)).toEqual(['Make another cover', 'Read it']);
  });

  it('about the whole comic: the page its checks found, never Share it', async () => {
    const { reply } = await turn(finished({ 2: [lantern] }), 'the faces look weird', [{ text: 'The faces look off to you.' }]);
    expect(reply.nextSteps?.map((s) => s.label)).toEqual(['Redraw page 2', 'Read it']);
    const quiet = await turn(finished(), 'the faces look weird', [{ text: 'The faces look off to you.' }]);
    expect(quiet.reply.nextSteps?.map((s) => s.label)).toEqual(['Read it']);
  });

  it('nothing named and one picture there: that page', () => {
    const doc = finished();
    doc.cover.render = { ...doc.cover.render, status: 'pending', asset: undefined } as unknown as Page['render'];
    for (const p of doc.pages.slice(1)) p.render = { ...p.render, status: 'pending', asset: undefined } as unknown as Page['render'];
    expect(complaintOf(doc, 'this looks wrong')).toEqual({ about: [doc.pages[0].id] });
    // With a page open that has no picture yet, "this" is not the other one: nobody is offered a redraw of it.
    expect(complaintOf(doc, 'this looks wrong', doc.pages[3].id)).toEqual({ about: [] });
    expect(complaintOf(doc, 'this looks wrong', doc.pages[0].id)).toEqual({ about: [doc.pages[0].id] });
    expect(complaintOf(finished(), 'this looks wrong')).toEqual({ about: [] });
  });

  it('a clear order to draw is not a complaint to talk about; nor is a comic with nothing drawn', async () => {
    const order = await turn(finished({ 2: [lantern] }), 'page 2 is bad, redo it', [{ text: 'On it.' }]);
    expect(reviewOf(order.reply.cards)).toBeUndefined();
    const planned = await turn(plannedDoc(), 'it looks random', [{ text: 'I hear you.' }]);
    expect(reviewOf(planned.reply.cards)).toBeUndefined();
    expect(complaintOf(finished(), 'page 40 is all wrong')).toBeNull();
  });

  it('no line on the page: set aside, never checked and nothing noted are three different things', () => {
    const doc = finished({ 2: [{ ...lantern, dismissed: true }] });
    const about = (n: number) => ({ about: [doc.pages.find((p) => p.n === n)!.id] });
    doc.pages[3].render = { ...doc.pages[3].render, qc: undefined } as Page['render'];
    expect(complaintLine(doc, about(2))).toContain('What my checks noted there is set aside, so tell me');
    expect(complaintLine(doc, about(3))).toContain('My checks noted nothing there, so tell me');
    expect(complaintLine(doc, about(4))).toContain('I have no check of that drawing, so tell me');
    expect(complaintNote(doc, about(2))).toContain('set aside by them');
    expect(complaintNote(doc, about(4))).toContain('never say the checks found nothing');
    expect(complaintNote(doc, about(4))).not.toContain('noted nothing');
  });

  it('a safety note is not handed to the model as something to fix', () => {
    const doc = finished({ 2: [{ ...lantern, note: 'blocked by the content policy' }] });
    expect(complaintNote(doc, { about: [] })).not.toContain('content policy');
  });

  it('later turns read the card as what is still there', () => {
    const doc = finished({ 2: [lantern] });
    const card: ReviewCard = { type: 'review', id: newId('card'), lines: bookReview(doc).lines.map((l) => l.key) };
    const told = conversationForDirector([{ id: 'u1', role: 'user', text: 'Review my comic', at: 0 }, { id: 'a1', role: 'assistant', text: 'I went through your 6 pages.', at: 1, cards: [card] }], 5, doc);
    expect(JSON.stringify(told)).toContain("showed the studio's checks of the drawn comic: 1 noted; still there: page 2: Panel 1: the parcel is in the wrong hand");
  });
});

it('an old saved comic opens unchanged', () => {
  const once = normalizeDoc(structuredClone(sixPageDrawnDoc()));
  expect(hashString(JSON.stringify(normalizeDoc(structuredClone(once))))).toBe(hashString(JSON.stringify(once)));
});
