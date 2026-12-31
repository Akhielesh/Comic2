// @vitest-environment node
// Writing the pages again, and bringing the old ones back (docs/features/comic-studio-v4.md § Writing again). Every door
// that would write a written book over puts up one priced question instead; what it replaces is kept and comes back for
// free; a page drawn meanwhile is never touched. Real session, fakes only: no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyOps, type DocOp, type StudioAction } from '../../../shared/comic/ops.js';
import { emptyRender, isPageStale, normalizeDoc, pageSpecHash, type Card, type ComicDoc, type Page, type WorkPlan } from '../../../shared/comic/doc.js';
import { quoteRenderPages } from '../../../shared/comic/plan.js';
import { OFFER_WAIT_WORDS, planTotalUsd } from '../../../shared/comic/workPlan.js';
import { DEFAULT_CAPS, type StudioCaps } from '../../../shared/comic/capabilities.js';
import { writeAgainOf, type WriteAgainAction } from '../../../shared/comic/planAsk.js';
import { liveWorkOf } from '../../../shared/comic/events.js';
import { costFormatterFor } from './costText.js';
import { JOB_TIMINGS, planPages, planInputHashOf, runAction, startAction, writingCostLine } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext, type TestContext } from './orchestrator.fakes.js';
import { isDrawnPage, onlyLookPictures, rewritesBook, writeAgainWords } from './planReplace.js';
import { recoveryOps, type StudioSession } from './session.js';
import { buildDirectorTools, createDirectorTurn, type DirectorTurn } from './tools.js';
import { proposeWorkPlan } from './workPlan.js';
import { writePagePlan } from './writer.js';

vi.mock('./writer.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./writer.js')>();
  return { ...actual, writePagePlan: vi.fn(actual.writePagePlan) };
});

const page = (n: number, words = `Beat ${n}`, id = `pg_${n}`): Page => ({
  id, n, summary: words, layout: '',
  panels: [1, 2].map((k) => ({ id: `pn_${id}_${k}`, n: k, size: 'medium', shot: 'medium', action: `${words}, moment ${k}`, castIds: ['c_maya'], lines: [{ id: `ln_${id}_${k}`, kind: 'speech' as const, speakerId: 'c_maya', text: `${words}!` }] })),
  render: emptyRender(), balloons: []
});
/** A written book, nothing drawn. */
const book = (count: number, change: (doc: ComicDoc) => void = () => undefined): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = Array.from({ length: count }, (_, i) => page(i + 1));
  doc.format = { ...doc.format, pageCount: count };
  change(doc);
  doc.planInputHash = planInputHashOf(doc);
  return doc;
};
/** The page as drawn for the words it has now. */
const drawn = (doc: ComicDoc, id: string, path: string, at = 5): DocOp => ({
  op: 'render', target: { kind: 'page', id },
  patch: { status: 'ready', specHash: pageSpecHash(doc, doc.pages.find((p) => p.id === id)!), asset: { path, source: 'generated', at } }
});
const paint = (doc: ComicDoc, ns: number[], at = 5): ComicDoc => applyOps(doc, ns.map((n) => drawn(doc, `pg_${n}`, `art/${n}.webp`, at)));

/** The writer: as many pages as the comic asks for (or the ones named), said to be `word`; `meanwhile` runs while it works. */
const writes = (word: string, meanwhile?: () => void | Promise<void>, newCast: ComicDoc['cast'] = []) =>
  vi.mocked(writePagePlan).mockImplementation(async ({ doc, llm, pageIds }) => {
    await llm.complete({ role: 'writer', messages: [{ role: 'user', content: 'plan' }] });
    await meanwhile?.();
    const pages = pageIds?.length
      ? doc.pages.filter((p) => pageIds.includes(p.id)).map((p) => ({ ...page(p.n, `${word} ${p.n}`, p.id) }))
      : Array.from({ length: doc.format.pageCount }, (_, i) => page(i + 1, `${word} ${i + 1}`, `new_${i + 1}`));
    if (newCast.length) for (const p of pages) p.panels[0].castIds = [...p.panels[0].castIds, ...newCast.map((c) => c.id)];
    return { pages, newCast, model: 'writer-x' };
  });

const start = (doc: ComicDoc, extra: Parameters<typeof testContext>[1] = {}): TestContext =>
  testContext(newSession(doc), { llm: scriptedLlm({ writer: Array.from({ length: 8 }, () => ({ text: '{}' })) }), ...extra });
const director = (ctx: TestContext, userText: string, init: Partial<DirectorTurn> = {}) => {
  const turn = createDirectorTurn({ userText, ...init });
  const tools = new Map(buildDirectorTools(ctx, turn).map((t) => [t.spec.function.name, t]));
  return { turn, call: async (name: string, args: Record<string, unknown> = {}) => String(await tools.get(name)!.execute(args)) };
};
type Notice = Extract<Card, { type: 'notice' }>;
const last = (ctx: TestContext) => ctx.session.doc.conversation.at(-1)!;
const questionIn = (cards: readonly Card[] | undefined): Notice => (cards ?? []).find((c) => writeAgainOf(c)) as Notice;
const said = (ctx: TestContext) => questionIn(last(ctx).cards);
const tap = (ctx: TestContext, card: Notice) => runAction(ctx, writeAgainOf(card) as StudioAction, { confirmed: true, origin: 'user' });
const writerRuns = () => vi.mocked(writePagePlan).mock.calls.length;
const words = (doc: ComicDoc) => [...doc.pages].sort((a, b) => a.n - b.n).map((p) => p.summary);
const beats = (word: string, count: number) => Array.from({ length: count }, (_, i) => `${word} ${i + 1}`);
/** Asks for another length and taps its button. */
const rewriteAs = async (ctx: TestContext, pageCount: number) => {
  await runAction(ctx, { type: 'plan_pages', pageCount }, { confirmed: true, origin: 'user' });
  await tap(ctx, said(ctx));
};
const bringBack = (ctx: TestContext) => runAction(ctx, { type: 'restore_plan', id: ctx.session.doc.keptPlan!.id }, { confirmed: true, origin: 'user' });

beforeEach(() => {
  JOB_TIMINGS.retryBackoffMs = 0;
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubEnv('COMIC_BOOK_LENGTH', 'all');
  writes('New');
});
afterEach(() => {
  vi.mocked(writePagePlan).mockReset();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('nothing writes the pages over without the tap on its button', () => {
  it('the board, an old card or an old client: one question with one priced button, nothing written or spent', async () => {
    const ctx = start(book(12));
    const before = ctx.session.doc;
    await runAction(ctx, { type: 'plan_pages', instructions: 'make it scarier' }, { confirmed: true, origin: 'user' });
    expect(writerRuns()).toBe(0);
    expect(ctx.session.doc.pages).toEqual(before.pages);
    expect(ctx.session.doc.spend.entries).toEqual([]);
    expect(ctx.session.doc.keptPlan).toBeUndefined();
    const msg = last(ctx);
    expect(msg.cards).toHaveLength(1);
    const card = said(ctx);
    expect(card.text).toBe('This writes all 12 pages again. I keep the old ones, so you can bring them back for free.');
    expect(card.fixes).toHaveLength(1);
    expect(card.fixes![0]).toMatchObject({ label: 'Write the pages again', free: false, action: { type: 'plan_pages', instructions: 'make it scarier', replaces: true, of: '' } });
    expect(writeAgainOf(card)!.quotedUsd).toBeGreaterThan(0);
    // The words name no price: the button has it, in this person's own terms.
    expect(`${card.text} ${card.fixes![0].label}`).not.toMatch(/[$%]/);
  });

  it('the tap writes them, says what it replaced and cost, and offers the way back', async () => {
    const ctx = start(book(12));
    await rewriteAs(ctx, 8);
    expect(words(ctx.session.doc)).toEqual(beats('New', 8));
    expect(ctx.session.doc.format.pageCount).toBe(8);
    expect(ctx.session.doc.keptPlan).toMatchObject({ pageCount: 12, castAdded: [] });
    expect(ctx.session.doc.keptPlan!.pages.map((p) => p.summary)).toEqual(beats('Beat', 12));
    const msg = last(ctx);
    expect(msg.text).toContain('This replaced your 12-page plan. I kept it.');
    expect(msg.text).toMatch(/Writing this cost (?:less than )?\$\d+\.\d\d\./);
    expect(msg.nextSteps?.[0]).toEqual({ label: 'Bring back the 12-page plan', action: { type: 'restore_plan', id: ctx.session.doc.keptPlan!.id }, usd: 0 });
  });

  it('says the new length, and nothing changes until the tap', async () => {
    const ctx = start(book(12));
    await runAction(ctx, { type: 'plan_pages', pageCount: 8 }, { confirmed: true });
    expect(said(ctx).fixes![0].label).toBe('Write the pages again as 8 pages');
    expect(said(ctx).text).toBe('This replaces the 12 pages you have. I keep the old ones, so you can bring them back for free.');
    expect(ctx.session.doc.format.pageCount).toBe(12);
    // Fewer pages cost less to write than more.
    const eight = writeAgainOf(said(ctx))!.quotedUsd!;
    await runAction(ctx, { type: 'plan_pages', pageCount: 20 }, { confirmed: true });
    expect(writeAgainOf(said(ctx))!.quotedUsd!).toBeGreaterThan(eight);
  });

  it('the Director, whatever was said, in any language: its question is in the reply and counts as no writer run', async () => {
    for (const text of ['write a new plan', 'पूरी कहानी फिर से लिखो', 'yes', 'go on then']) {
      vi.mocked(writePagePlan).mockClear();
      const ctx = start(book(6));
      const t = director(ctx, text);
      const out = await t.call('plan_pages', { instructions: 'scarier' });
      expect(out).toMatch(/^Not written yet/);
      expect(writerRuns()).toBe(0);
      expect(t.turn).toMatchObject({ gated: true, outcome: 'gated', paidText: 0 });
      expect(t.turn.plannedThisTurn).toBeFalsy();
      // Nothing in the chat before the reply; the same button works whatever the language was.
      expect(ctx.session.doc.conversation).toEqual([]);
      await tap(ctx, questionIn(t.turn.cards));
      expect(words(ctx.session.doc)).toEqual(beats('New', 6));
    }
  });

  it('naming every page to revise_pages is the whole book too, and so are two halves in one reply', async () => {
    const all = start(book(4));
    const a = director(all, 'make every page funnier');
    expect(await a.call('revise_pages', { pages: [1, 2, 3, 4], instructions: 'funnier' })).toMatch(/^Not written yet/);
    expect(writerRuns()).toBe(0);
    await tap(all, questionIn(a.turn.cards));
    expect(words(all.session.doc)).toEqual(beats('New', 4));

    const halves = start(book(4));
    const h = director(halves, 'make every page funnier');
    writes('New');
    expect(await h.call('revise_pages', { pages: [1, 2], instructions: 'funnier' })).toMatch(/Rewrote|New 1/);
    expect(await h.call('revise_pages', { pages: [3, 4], instructions: 'funnier' })).toMatch(/^Not written yet/);
    expect(words(halves.session.doc)).toEqual(['New 1', 'New 2', 'Beat 3', 'Beat 4']);
    // Its button writes the two it named, and those only.
    expect(questionIn(h.turn.cards).fixes![0].label).toBe('Write 2 pages again');
    await tap(halves, questionIn(h.turn.cards));
    expect(words(halves.session.doc)).toEqual(beats('New', 4));
  });

  it('a new length through set_format asks the same, changes nothing yet, and still sets the rest', async () => {
    const ctx = start(book(12));
    const t = director(ctx, 'make it a black and white comic of 8 pages');
    const out = await t.call('set_format', { pageCount: 8, colorMode: 'bw' });
    expect(out).toContain('Not written yet');
    expect(ctx.session.doc.format).toMatchObject({ pageCount: 12, colorMode: 'bw' });
    expect(ctx.session.doc.pages).toHaveLength(12);
    expect(writeAgainOf(questionIn(t.turn.cards))).toMatchObject({ pageCount: 8 });
    // One reply asks it once, however many tools reach it: the newest question stays, with that length.
    await t.call('plan_pages', { instructions: 'end on the roof' });
    expect(t.turn.cards.filter((c) => writeAgainOf(c))).toHaveLength(1);
    expect(writeAgainOf(questionIn(t.turn.cards))).toMatchObject({ pageCount: 8, instructions: 'end on the roof' });
    expect(writerRuns()).toBe(0);
    // The length it has already is no question at all.
    const same = director(ctx, 'I want 12 pages');
    expect(await same.call('set_format', { pageCount: 12 })).toContain('has 12 pages already');
    expect(same.turn.cards).toEqual([]);
  });

  it('a request for looks is sent to the looks tool, never to the writer', async () => {
    const ctx = start(book(6));
    const t = director(ctx, 'show me 4 different styles for page 1');
    expect(await t.call('plan_pages', {})).toMatch(/^Error: The user asked to see drawn looks of page 1\. Call propose_styles with page 1 and count 4/);
    expect(await t.call('set_format', { pageCount: 4 })).toMatch(/^Error: The user asked to see drawn looks/);
    expect(t.turn.cards).toEqual([]);
    expect(ctx.session.doc.format.pageCount).toBe(6);
  });
});

describe('what is not asked', () => {
  it('some pages of the book are written at once, with what it cost on the turn', async () => {
    const ctx = start(book(12));
    const t = director(ctx, 'make page 3 calmer');
    await t.call('revise_pages', { pages: [3], instructions: 'calmer' });
    expect(words(ctx.session.doc)[2]).toBe('New 3');
    expect(ctx.session.doc.keptPlan).toBeUndefined();
    expect(t.turn.wroteUsd).toBeGreaterThan(0);
    expect(t.turn.cards.some((c) => writeAgainOf(c))).toBe(false);
  });

  it('a first plan, pages with nothing written on them, and an unchanged plan (free) go on as before', async () => {
    const first = start(book(3, (d) => { d.pages = []; d.planStatus = 'none'; }));
    await runAction(first, { type: 'plan_pages' }, { confirmed: true });
    expect(words(first.session.doc)).toEqual(beats('New', 3));
    expect(last(first).text).not.toContain('replaced');

    const blank = start(book(2, (d) => { d.pages = d.pages.map((p) => ({ ...p, summary: '', panels: [] })); }));
    await runAction(blank, { type: 'plan_pages', instructions: 'begin' }, { confirmed: true });
    expect(words(blank.session.doc)).toEqual(beats('New', 2));
    expect(blank.session.doc.keptPlan).toBeUndefined();

    const same = start(book(3));
    await runAction(same, { type: 'plan_pages' }, { confirmed: true });
    expect(last(same).text).toContain('Nothing changed since the plan was written');
    expect(writerRuns()).toBe(2);
  });

  it("a plan of work's own row was approved already: it writes, and the plan it replaces is still kept", async () => {
    const ctx = start(book(4));
    const out = await planPages(ctx, { instructions: 'faster' }, { planStep: true } as never);
    expect(out.status).toBe('done');
    expect(ctx.session.doc.keptPlan).toMatchObject({ pageCount: 4 });
  });

  it('reads which pages make a whole book', () => {
    const doc = book(6);
    expect(rewritesBook(doc)).toBe(true);
    expect(rewritesBook(doc, ['pg_1'])).toBe(false);
    expect(rewritesBook(doc, ['pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5'])).toBe(false);
    expect(rewritesBook(doc, ['pg_4', 'pg_5', 'pg_6'], ['pg_1', 'pg_2', 'pg_3'])).toBe(true);
    // Every page still to be drawn, when that is most of the book; the last one alone is not.
    expect(rewritesBook(paint(doc, [1, 2]), ['pg_3', 'pg_4', 'pg_5', 'pg_6'])).toBe(true);
    expect(rewritesBook(paint(doc, [1, 2, 3, 4, 5]), ['pg_6'])).toBe(false);
    expect(rewritesBook({ ...doc, pages: [] })).toBe(false);
  });
});

describe('money', () => {
  it('a price that grew since, or none at all, asks again before anything is written', async () => {
    const ctx = start(book(6));
    await runAction(ctx, { type: 'plan_pages', instructions: 'x' }, { confirmed: true });
    const action = writeAgainOf(said(ctx))!;
    await runAction(ctx, { ...action, quotedUsd: action.quotedUsd! / 100 }, { confirmed: true });
    expect(last(ctx).text).toMatch(/^The price has changed, so I am asking again\. This writes all 6 pages again\./);
    expect(writeAgainOf(said(ctx))!.quotedUsd).toBe(action.quotedUsd);
    for (const quotedUsd of [undefined, 0, -1, Number.NaN, 'free' as never]) await runAction(ctx, { ...action, quotedUsd }, { confirmed: true });
    expect(writerRuns()).toBe(0);
    expect(ctx.session.doc.spend.entries).toEqual([]);
  });

  it('a second tap, an old card and another tab write nothing twice', async () => {
    const ctx = start(book(6));
    await runAction(ctx, { type: 'plan_pages', pageCount: 4 }, { confirmed: true });
    const card = said(ctx);
    await tap(ctx, card);
    expect(writerRuns()).toBe(1);
    await tap(ctx, card);
    expect(writerRuns()).toBe(1);
    expect(last(ctx).text).toBe("Those pages are written already, so I didn't write them twice. Nothing was spent.");
    // A door that does not say which plan it was about: a second press right after the first is the same press.
    await runAction(ctx, { type: 'plan_pages', instructions: 'again', replaces: true, quotedUsd: 99 }, { confirmed: true });
    expect(writerRuns()).toBe(1);
    expect(ctx.session.doc.keptPlan!.pages.map((p) => p.summary)).toEqual(beats('Beat', 6));
  });

  it('somebody who sees a share of usage never reads a dollar', async () => {
    const caps: StudioCaps = { ...DEFAULT_CAPS, usage: { governed: true, pctLeft: 70, exhausted: false, pctPerStandardPage: 2 } };
    const ctx = start(book(6), { caps });
    const t = director(ctx, 'write it again');
    const told = await t.call('plan_pages', { instructions: 'x' });
    expect(told).not.toContain('$');
    await tap(ctx, questionIn(t.turn.cards));
    expect(last(ctx).text).toMatch(/Writing this cost .*of your usage\./);
    expect(JSON.stringify([last(ctx).text, (last(ctx).nextSteps ?? []).map((s) => s.label)])).not.toContain('$');
    expect(writingCostLine({ caps }, 0.4)).toBe(`Writing this cost ${costFormatterFor({ caps })(0.4)}.`);
    expect(writingCostLine({ caps }, 0)).toBe('');
  });

  it("a child's length stays inside what children get", async () => {
    const caps: StudioCaps = { ...DEFAULT_CAPS, youngCreator: true };
    const ctx = start(book(4), { caps });
    await runAction(ctx, { type: 'plan_pages', pageCount: 38 }, { confirmed: true });
    const asked = writeAgainOf(said(ctx))!.pageCount!;
    expect(asked).toBeLessThan(38);
    // Nor through the button's own fields, sent by hand.
    await runAction(ctx, { type: 'plan_pages', pageCount: 38, replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(ctx.session.doc.pages).toHaveLength(asked);
  });

  it('at the budget cap the tap writes nothing', async () => {
    const ctx = start(book(4, (d) => { d.settings = { ...d.settings, budgetUsd: 0.05 }; d.spend = { ...d.spend, totalUsd: 0.09 }; }));
    await runAction(ctx, { type: 'plan_pages', replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(writerRuns()).toBe(0);
    expect(last(ctx).text).toContain('Nothing was spent');
  });
});

describe('while the writer works', () => {
  it('the session says so (never stored), and stops saying so when it lands, fails or is only asked', async () => {
    const ctx = start(book(4));
    let during: unknown;
    let live: unknown;
    writes('New', () => {
      during = ctx.session.planning;
      live = liveWorkOf((ctx.session as StudioSession).live);
    });
    await runAction(ctx, { type: 'plan_pages', pageCount: 3 }, { confirmed: true });
    expect(ctx.session.planning).toBeNull();
    await tap(ctx, said(ctx));
    expect(during).toMatchObject({ pageIds: 'all' });
    expect(live).toMatchObject({ planning: true });
    expect(ctx.session.planning).toBeNull();
    expect(JSON.stringify(ctx.session.doc)).not.toContain('"planning"');

    vi.mocked(writePagePlan).mockRejectedValue(new Error('no answer'));
    const pages = ctx.session.doc.pages;
    await runAction(ctx, { type: 'plan_pages', instructions: 'x', replaces: true, quotedUsd: 99, of: ctx.session.doc.keptPlan!.id }, { confirmed: true }).catch(() => undefined);
    expect(ctx.session.planning).toBeNull();
    expect(ctx.session.doc.pages).toEqual(pages);
    expect(ctx.session.doc.keptPlan!.pageCount).toBe(4);
  });

  it('a paused book does not go on: what is left of it is for the old pages; once they are written it is still the person’s to decide', async () => {
    const ctx = start(book(4));
    const out = await proposeWorkPlan(ctx, 'book', { origin: 'job' });
    if (!out.ok) throw new Error(out.reason);
    ctx.session.commit([{ op: 'work_plan', plan: { ...ctx.session.doc.workPlan!, status: 'paused', approvedAt: 2, stop: { reason: 'stopped', at: 3 } } }]);
    let answer: { status?: string; message?: string } | undefined;
    writes('New', async () => {
      const r = await startAction(ctx, { type: 'resume_work_plan', planId: out.plan.id, quotedUsd: planTotalUsd(out.plan.steps) }, { confirmed: true, origin: 'user' });
      answer = r.outcome as never;
      await r.done;
    });
    await rewriteAs(ctx, 3);
    await ctx.settled();
    expect(answer).toMatchObject({ status: 'blocked', message: `${OFFER_WAIT_WORDS.writing} Nothing was started.` });
    expect(ctx.session.doc.workPlan?.status).not.toBe('running');
    expect(ctx.session.doc.spend.entries.filter((e) => e.kind === 'page' || e.kind === 'sheet')).toEqual([]);
    expect(words(ctx.session.doc)).toEqual(beats('New', 3));
  });

  it('drawing the pages that are being written waits for them; a page that is not being written may draw', async () => {
    const ask = async (writing: string[] | undefined, drawing: string[]) => {
      const ctx = start(book(4));
      let answer: { status?: string; message?: string } | undefined;
      let pages: Promise<unknown> | undefined;
      writes('New', async () => {
        const usd = quoteRenderPages(ctx.session.doc, { byok: false, tier: ctx.session.doc.settings.quality, pageIds: drawing }).usd;
        const r = await startAction(ctx, { type: 'render_pages', pageIds: drawing, quotedUsd: usd }, { confirmed: true, origin: 'user' });
        answer = r.outcome as never;
        pages = r.done;
      });
      if (writing) await planPages(ctx, { instructions: 'calmer', pageIds: writing });
      else await rewriteAs(ctx, 3);
      await pages;
      await ctx.settled();
      return { ctx, answer };
    };
    for (const pages of [['pg_1'], ['pg_1', 'pg_2', 'pg_3', 'pg_4']]) {
      const all = await ask(undefined, pages);
      expect(all.answer).toMatchObject({ status: 'blocked', message: expect.stringContaining(OFFER_WAIT_WORDS.writing) });
      expect(all.ctx.session.doc.spend.entries.filter((e) => e.kind === 'page')).toEqual([]);
      expect(words(all.ctx.session.doc)).toEqual(beats('New', 3));
    }
    expect((await ask(['pg_2'], ['pg_2', 'pg_3'])).answer).toMatchObject({ status: 'blocked' });
    expect((await ask(['pg_2'], ['pg_3'])).answer?.status).not.toBe('blocked');
  });

  it('a page drawn, or being drawn, meanwhile keeps its words and its picture', async () => {
    const ctx = start(book(4));
    writes('New', () => {
      ctx.session.commit([drawn(ctx.session.doc, 'pg_1', 'art/late.webp'), { op: 'render', target: { kind: 'page', id: 'pg_3' }, patch: { status: 'rendering' } }]);
    });
    await rewriteAs(ctx, 3);
    const doc = ctx.session.doc;
    expect(words(doc)).toEqual(['New 1', 'New 2', 'New 3', 'Beat 1', 'Beat 3']);
    expect(doc.pages.find((p) => p.id === 'pg_1')).toMatchObject({ n: 4, render: { status: 'ready', asset: { path: 'art/late.webp' } } });
    expect(isPageStale(doc, doc.pages.find((p) => p.id === 'pg_1')!)).toBe(false);
    expect(doc.pages.find((p) => p.id === 'pg_3')).toMatchObject({ n: 5, render: { status: 'rendering' } });
    expect(doc.pages.filter((p) => p.summary.startsWith('New')).every((p) => p.render.status === 'none')).toBe(true);
    expect(doc.trash ?? []).toEqual([]);
    expect(last(ctx).text).toContain('Pages 4 and 5 were drawn while I was writing, so they stay at the end as they were.');
  });

  it('a length the person sets meanwhile stays theirs, and is told', async () => {
    const ctx = start(book(6));
    writes('New', () => { ctx.session.commit([{ op: 'format', patch: { pageCount: 9 } }]); });
    await rewriteAs(ctx, 4);
    expect(words(ctx.session.doc)).toEqual(beats('New', 4));
    expect(ctx.session.doc.format.pageCount).toBe(9);
    expect(last(ctx).text).toContain('You changed the page count while I was writing.');
    expect(last(ctx).nextSteps!.map((s) => s.label).slice(0, 2)).toEqual(['Update the plan', 'Bring back the 6-page plan']);
  });

  it('the same for pages rewritten in place: the others get their new words', async () => {
    const ctx = start(book(6));
    writes('New', () => { ctx.session.commit([drawn(ctx.session.doc, 'pg_2', 'art/late.webp')]); });
    await planPages(ctx, { instructions: 'calmer', pageIds: ['pg_2', 'pg_3'] });
    expect(words(ctx.session.doc)).toEqual(['Beat 1', 'Beat 2', 'New 3', 'Beat 4', 'Beat 5', 'Beat 6']);
    expect(last(ctx).text).toContain('Page 2 was being drawn while I was writing, so it keeps its words.');
  });

  it('pages being drawn, or a plan of work running, are never written over', async () => {
    const busy = start(applyOps(book(4), [{ op: 'render', target: { kind: 'page', id: 'pg_2' }, patch: { status: 'queued' } }]));
    await runAction(busy, { type: 'plan_pages', instructions: 'x', replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(last(busy).text).toContain('Page 2 is being drawn right now.');

    const running = { id: 'wp_1', kind: 'run', status: 'running', steps: [], createdAt: 1 } as unknown as WorkPlan;
    const ctx = start({ ...book(4), workPlan: running });
    await runAction(ctx, { type: 'plan_pages', instructions: 'x' }, { confirmed: true });
    expect(last(ctx).text).toContain('Your comic is being drawn right now.');
    const t = director(ctx, 'make page 2 calmer');
    expect(await t.call('revise_pages', { pages: [2], instructions: 'calmer' })).toMatch(/^Refused: the plan of work/);
    expect(writerRuns()).toBe(0);
  });
});

describe('a page that only shows a look', () => {
  const look = (doc: ComicDoc): ComicDoc => {
    const pic = { path: 'looks/ink.webp', source: 'generated' as const, at: 4 };
    const options = [{ id: 'so_1', name: 'Ink', spec: 'ink', render: { ...emptyRender(), status: 'ready' as const, asset: pic } }];
    return applyOps({ ...doc, style: { ...doc.style, options } as ComicDoc['style'] }, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: pic } }]);
  };

  it('is still to be drawn: another length is offered, says so, and the look stays in Style', async () => {
    const doc = look(book(12));
    expect(onlyLookPictures(doc, doc.pages[0])).toBe(true);
    expect(isDrawnPage(doc, doc.pages[0])).toBe(false);
    const ctx = start(doc);
    await runAction(ctx, { type: 'plan_pages', pageCount: 8 }, { confirmed: true });
    expect(said(ctx).text).toContain('Page 1 gets drawn again with the new story.');
    await tap(ctx, said(ctx));
    const after = ctx.session.doc;
    expect(words(after)).toEqual(beats('New', 8));
    // The picture of the old story is never under the new words.
    expect(after.pages[0].render).toMatchObject({ status: 'none' });
    expect(after.pages[0].id).not.toBe('pg_1');
    expect(after.style.options[0].render.asset?.path).toBe('looks/ink.webp');
    expect(after.trash ?? []).toEqual([]);
  });
});

describe('a look on page 1 of a book that is being drawn', () => {
  const pic = (path: string) => ({ path, source: 'generated' as const, at: 4 });
  const drawnOn = (doc: ComicDoc, id: string, path: string): ComicDoc => applyOps(doc, [{ op: 'render', target: { kind: 'page', id }, patch: { status: 'ready', asset: pic(path) } }]);

  it('still counts as a look when its option left the list, and as a finished page once another page is drawn', () => {
    const plan = book(12);
    const doc = drawnOn({ ...plan, style: { ...plan.style, options: [], board: pic('looks/ink.webp') } as ComicDoc['style'] }, 'pg_1', 'looks/ink.webp');
    expect(isDrawnPage(doc, doc.pages[0])).toBe(false);
    const later = drawnOn(doc, 'pg_2', 'pages/two.webp');
    expect(isDrawnPage(later, later.pages[0])).toBe(true);
    // Writing page 1 again is one page of a book under way, not the book again.
    expect(rewritesBook(later, ['pg_1'])).toBe(false);
  });
});

describe('Bring back the 12-page plan', () => {
  it('changes places with the plan the comic has, both ways, free and with no writer', async () => {
    const ctx = start(book(12));
    await rewriteAs(ctx, 8);
    const spent = ctx.session.doc.spend.totalUsd;
    await bringBack(ctx);
    expect(words(ctx.session.doc)).toEqual(beats('Beat', 12));
    expect(ctx.session.doc).toMatchObject({ format: { pageCount: 12 }, planStatus: 'draft', keptPlan: { pageCount: 8 } });
    expect(ctx.session.doc.pages.map((p) => p.n)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(last(ctx).text).toBe('Your 12-page plan is back, for free. I kept the other one too, so you can switch again.');
    expect(last(ctx).nextSteps?.[0]).toMatchObject({ label: 'Switch to the 8-page plan', usd: 0 });
    await bringBack(ctx);
    expect(words(ctx.session.doc)).toEqual(beats('New', 8));
    expect(writerRuns()).toBe(1);
    expect(ctx.session.doc.spend.totalUsd).toBe(spent);
    // And the plan it is again is the plan that was written: asking for it once more stays free.
    await bringBack(ctx);
    await runAction(ctx, { type: 'plan_pages' }, { confirmed: true });
    expect(last(ctx).text).toContain('Nothing changed since the plan was written');
  });

  it('keeps words only, and a second rewrite keeps the plan it replaces', async () => {
    const ctx = start(paint(book(4), [2]));
    await runAction(ctx, { type: 'plan_pages', instructions: 'x' }, { confirmed: true });
    expect(said(ctx).text).toContain('Page 2 is drawn. It keeps its picture until you draw it again.');
    await tap(ctx, said(ctx));
    expect(JSON.stringify(ctx.session.doc.keptPlan)).not.toContain('art/2.webp');
    expect(ctx.session.doc.keptPlan!.pages.every((p) => p.render.status === 'none')).toBe(true);
    writes('Newer');
    await runAction(ctx, { type: 'plan_pages', instructions: 'y' }, { confirmed: true });
    await tap(ctx, said(ctx));
    expect(ctx.session.doc.keptPlan!.pages.map((p) => p.summary)).toEqual(beats('New', 4));
  });

  it('a page drawn before it was rewritten has its picture under its own words again, up to date', async () => {
    const ctx = start(paint(book(4), [2]));
    await runAction(ctx, { type: 'plan_pages', instructions: 'x', replaces: true, quotedUsd: 99, of: '' }, { confirmed: true });
    expect(isPageStale(ctx.session.doc, ctx.session.doc.pages[1])).toBe(true);
    await bringBack(ctx);
    const two = ctx.session.doc.pages[1];
    expect(two).toMatchObject({ summary: 'Beat 2', render: { status: 'ready', asset: { path: 'art/2.webp' } } });
    expect(isPageStale(ctx.session.doc, two)).toBe(false);
    expect(ctx.session.doc.trash ?? []).toEqual([]);
  });

  it('a picture drawn for the newer plan never lands under the old words: it is in Deleted, and comes back with its plan', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
    const ctx = start(book(4));
    await rewriteAs(ctx, 3);
    vi.setSystemTime(1_800_000_060_000);
    const first = ctx.session.doc.pages[0].id;
    ctx.session.commit([drawn(ctx.session.doc, first, 'art/new-1.webp', Date.now())]);
    vi.setSystemTime(1_800_000_120_000);
    await bringBack(ctx);
    const doc = ctx.session.doc;
    expect(words(doc)).toEqual(beats('Beat', 4));
    expect(doc.pages.every((p) => p.render.status === 'none')).toBe(true);
    expect(doc.trash!.map((t) => t.page.render.asset?.path)).toEqual(['art/new-1.webp']);
    expect(doc.pages.some((p) => p.id === doc.trash![0].page.id)).toBe(false);
    expect(new Set(doc.pages.flatMap((p) => [p.id, ...p.panels.flatMap((x) => [x.id, ...x.lines.map((l) => l.id)])])).size).toBe(4 * (1 + 2 + 2));
    expect(last(ctx).text).toContain('The picture drawn for the other plan is in Media, Deleted.');
    await bringBack(ctx);
    expect(words(ctx.session.doc)).toEqual(beats('New', 3));
    expect(ctx.session.doc.pages[0].render.asset?.path).toBe('art/new-1.webp');
    expect(isPageStale(ctx.session.doc, ctx.session.doc.pages[0])).toBe(false);
    expect(ctx.session.doc.trash ?? []).toEqual([]);
  });

  it('people the newer plan brought leave with it and come back with it; anyone touched stays', async () => {
    const newcomer = (id: string, name: string): ComicDoc['cast'][number] => ({ id, name, tier: 'support', look: { summary: `${name} in a grey coat` }, refs: [], sheet: emptyRender() });
    const ctx = start(book(4));
    writes('New', undefined, [newcomer('c_tilda', 'Tilda'), newcomer('c_otto', 'Otto')]);
    await rewriteAs(ctx, 3);
    const names = () => ctx.session.doc.cast.map((c) => c.name).sort();
    expect(names()).toEqual(['Arjun', 'Maya', 'Otto', 'Tilda']);
    const otto = ctx.session.doc.cast.find((c) => c.name === 'Otto')!;
    ctx.session.commit([{ op: 'character', id: otto.id, patch: { look: { summary: 'Otto in a red coat' } } }]);
    await bringBack(ctx);
    expect(names()).toEqual(['Arjun', 'Maya', 'Otto']);
    await bringBack(ctx);
    expect(names()).toEqual(['Arjun', 'Maya', 'Otto', 'Tilda']);
    const tilda = ctx.session.doc.cast.find((c) => c.name === 'Tilda')!;
    expect(ctx.session.doc.pages[0].panels[0].castIds).toContain(tilda.id);
  });

  it('an old button, pages being written and pages being drawn change nothing', async () => {
    const ctx = start(book(4));
    await rewriteAs(ctx, 3);
    const old = ctx.session.doc.keptPlan!.id;
    await bringBack(ctx);
    const pages = ctx.session.doc.pages;
    await runAction(ctx, { type: 'restore_plan', id: old }, { confirmed: true });
    expect(last(ctx).text).toBe("That plan isn't kept any more. Your pages are as they are.");
    ctx.session.planning = { pageIds: 'all', since: 1 };
    await bringBack(ctx);
    expect(last(ctx).text).toContain("I'm writing the pages now.");
    ctx.session.planning = null;
    ctx.session.commit([{ op: 'render', target: { kind: 'page', id: ctx.session.doc.pages[0].id }, patch: { status: 'rendering' } }]);
    await bringBack(ctx);
    expect(last(ctx).text).toContain('Pages are being drawn right now.');
    expect(ctx.session.doc.pages.map((p) => p.summary)).toEqual(pages.map((p) => p.summary));
  });

  it('survives a restart, and is let go once the whole book is drawn', async () => {
    const ctx = start(book(4));
    await rewriteAs(ctx, 3);
    const again = start(normalizeDoc(JSON.parse(JSON.stringify(ctx.session.doc))));
    expect(again.session.planning).toBeNull();
    expect(recoveryOps(again.session.doc, { now: Date.now(), allInFlight: true }).some((o) => o.op === 'kept_plan')).toBe(false);
    await bringBack(again);
    expect(words(again.session.doc)).toEqual(beats('Beat', 4));

    const finished = applyOps(ctx.session.doc, ctx.session.doc.pages.map((p) => drawn(ctx.session.doc, p.id, `art/${p.id}.webp`)));
    expect(recoveryOps(finished, { now: Date.now(), allInFlight: true })).toContainEqual({ op: 'kept_plan', plan: null });
  });
});

describe('the words of the question', () => {
  it('one page, some pages, and a partly drawn book', () => {
    expect(writeAgainWords(book(1), 1)).toEqual({ label: 'Write the page again', text: 'This writes your page again. I keep the old one, so you can bring it back for free.' });
    expect(writeAgainWords(book(4), 2, { pageIds: ['pg_3', 'pg_4'] })).toEqual({ label: 'Write 2 pages again', text: 'This writes 2 of your 4 pages again. I keep the old ones, so you can bring them back for free.' });
    expect(writeAgainWords(paint(book(6), [1, 2]), 5, { drawnStay: true })).toEqual({
      label: 'Make it 5 pages',
      text: 'This writes pages 3, 4, 5 and 6 again, so your comic is 5 pages. Pages 1 and 2 stay exactly as drawn. I keep the old ones, so you can bring them back for free.'
    });
    for (const doc of [book(1), book(4), paint(book(6), [1, 2, 3])]) {
      const { label, text } = writeAgainWords(doc, 3);
      expect(`${label} ${text}`).not.toMatch(/[—–$%!]|\b(?:sheet|render|gate|breakdown|token)s?\b/i);
    }
  });
});

// The action type is what the button carries; a stray field never widens it.
const _shape: WriteAgainAction = { type: 'plan_pages', replaces: true, quotedUsd: 1, of: '' };
void _shape;
