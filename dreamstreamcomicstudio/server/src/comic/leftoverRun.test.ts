// @vitest-environment node
// What is left of a plan that stopped (kind 'run'), offered on its one card: the card follows what is done another way,
// it waits while new character pictures are drawn, and a "draw the cover" in the chat brings that card, never a second
// Approve beside it (docs/features/simple-creation.md § One offer). Fakes and synthetic comics only: no paid call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isPageStale, type Card, type ComicDoc, type WorkPlan } from '../../../shared/comic/doc.js';
import { premiereDue } from '../../../shared/comic/finish.js';
import type { DocOp, StudioAction } from '../../../shared/comic/ops.js';
import { coverOutOfDate } from '../../../shared/comic/pictureFreshness.js';
import { inverseOps } from '../../../shared/comic/undo.js';
import { OFFER_WAIT_WORDS, planTotalUsd } from '../../../shared/comic/workPlan.js';
import { startAction, withPictureMarks, type RunActionOptions } from './jobs.js';
import { registryPriceBook } from './models/index.js';
import { newSession, plannedDoc, testContext, type TestContext } from './orchestrator.fakes.js';
import { buildDirectorTools, createDirectorTurn } from './tools.js';
import { offerForReply, proposeWorkPlan, refreshOfferedBook } from './workPlan.js';

beforeEach(() => {
  for (const k of ['info', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const USER: RunActionOptions = { confirmed: true, origin: 'user' };
const go = async (ctx: TestContext, action: StudioAction) => {
  const started = await startAction(ctx, action, USER);
  await started.done;
  await ctx.settled();
  return started.outcome;
};
const kinds = (doc: ComicDoc) => doc.workPlan!.steps.map((s) => s.kind);
const openCards = (doc: ComicDoc) => doc.conversation.flatMap((m) => m.cards || []).filter((c: Card) => (c.type === 'work_plan' || c.type === 'gate') && !(c as { closed?: string }).closed);
/** What was paid for a picture since `from`, in order. */
const paid = (doc: ComicDoc, from = 0) =>
  doc.spend.entries
    .filter((e) => e.usd > 0 && e.kind !== 'qc')
    .map((e) => e.target ?? e.label)
    .reverse()
    .slice(from);
const approve = (plan: WorkPlan, extra: { checkpoints?: string[] } = {}): StudioAction => ({ type: 'approve_work_plan', planId: plan.id, quotedUsd: planTotalUsd(plan.steps), ...extra });
const offered = async (ctx: TestContext) => {
  const out = await proposeWorkPlan(ctx, 'book', { origin: 'job' });
  if (!out.ok) throw new Error(out.reason);
  return out.plan;
};
const newCoat = (doc: ComicDoc): DocOp[] => [{ op: 'character', id: 'c_maya', patch: { look: { ...doc.cast[0].look, outfit: 'a blue coat' } } }];

/** The book's pages are drawn; it stopped to show them before the cover. */
const stoppedAtCover = async () => {
  const session = newSession(plannedDoc());
  const ctx = testContext(session);
  const plan = await offered(ctx);
  await go(ctx, approve(plan, { checkpoints: [plan.steps.find((s) => s.kind === 'cover')!.id] }));
  expect(session.doc.workPlan).toMatchObject({ kind: 'run', status: 'proposed' });
  expect(kinds(session.doc)).toEqual(['cover', 'ready']);
  return { session, ctx };
};
/** Maya's look changed while the book was being drawn: her picture and two pages have to be drawn again. */
const grewWhileDrawing = async () => {
  const session = newSession(plannedDoc());
  const ctx = testContext(session);
  const before: ComicDoc[] = [];
  ctx.imagesFake.behave = ((_req: unknown, i: number) => {
    if (i === 4) {
      before.push(session.doc);
      session.commit(withPictureMarks(session.doc, newCoat(session.doc)), { origin: 'user' });
    }
  }) as never;
  await go(ctx, approve(await offered(ctx)));
  ctx.imagesFake.behave = undefined;
  expect(session.doc.workPlan).toMatchObject({ kind: 'run', status: 'proposed', stop: { reason: 'grew' } });
  expect(kinds(session.doc)).toEqual(['sheets', 'pages', 'cover', 'ready']);
  return { session, ctx, before: before[0] };
};

describe('the card of what is left follows the comic', () => {
  it('closes once the cover is drawn with its own button, and the book is finished', async () => {
    const { session, ctx } = await stoppedAtCover();
    await go(ctx, { type: 'render_cover', quotedUsd: 5 });
    expect(session.doc.workPlan?.status).toBe('replaced');
    expect(openCards(session.doc)).toEqual([]);
    expect(premiereDue(session.doc)).toBe(true);
  });

  it('closes when they want no cover', async () => {
    const { session, ctx } = await stoppedAtCover();
    session.commit([{ op: 'book', patch: { cover: 'none' } }], { origin: 'user' });
    expect(await refreshOfferedBook(ctx)).toMatchObject({ changed: true, closed: true });
    expect(openCards(session.doc)).toEqual([]);
  });

  it('asks only for the cover again once the change that needed the redraw is undone', async () => {
    const { session, ctx, before } = await grewWhileDrawing();
    const was = planTotalUsd(session.doc.workPlan!.steps);
    const id = session.doc.workPlan!.id;
    session.commit(withPictureMarks(session.doc, inverseOps(before, newCoat(before))!), { origin: 'user' });
    expect(await refreshOfferedBook(ctx)).toMatchObject({ changed: true, closed: false });
    expect(session.doc.workPlan).toMatchObject({ id, kind: 'run', status: 'proposed' });
    expect(kinds(session.doc)).toEqual(['cover', 'ready']);
    expect(planTotalUsd(session.doc.workPlan!.steps)).toBeLessThan(was);
    expect(openCards(session.doc)).toHaveLength(1);
  });
});

describe('Approve waits for new character pictures', () => {
  it('the pages are redrawn from the board: nothing is painted from the old picture, then the cover is approved', async () => {
    const { session, ctx } = await grewWhileDrawing();
    const from = paid(session.doc).length;
    ctx.imagesFake.behave = (async () => void (await new Promise((r) => setTimeout(r, 30)))) as never;
    const redraw = await startAction(ctx, { type: 'render_pages', quotedUsd: 5 }, USER);
    expect(session.doc.cast[0].sheet.status).toMatch(/queued|rendering/);
    const early = await startAction(ctx, approve(session.doc.workPlan!), USER);
    expect(early.outcome).toMatchObject({ status: 'blocked', message: `${OFFER_WAIT_WORDS.sheets} Nothing was started.` });
    await Promise.all([redraw.done, early.done]);
    await ctx.settled();
    expect(paid(session.doc, from)).not.toContain('cover');
    ctx.imagesFake.behave = undefined;
    await go(ctx, approve(session.doc.workPlan!));
    expect(paid(session.doc, from).filter((t) => t === 'cover')).toHaveLength(1);
    expect(openCards(session.doc)).toEqual([]);
  });
});

describe('a picture waits for the pictures of its own people', () => {
  it('a cover started from the board while they are drawn again: it starts at once, and is painted and paid for once', async () => {
    const { session, ctx } = await grewWhileDrawing();
    await go(ctx, { type: 'decline_work_plan', planId: session.doc.workPlan!.id });
    await go(ctx, { type: 'render_pages', quotedUsd: 5 });
    session.commit(withPictureMarks(session.doc, [{ op: 'character', id: 'c_maya', patch: { look: { ...session.doc.cast[0].look, outfit: 'a red coat' } } }]), { origin: 'user' });
    const from = paid(session.doc).length;
    ctx.imagesFake.behave = (async () => void (await new Promise((r) => setTimeout(r, 40)))) as never;
    const sheet = await startAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'], quotedUsd: 5 } as StudioAction, USER);
    const at = ctx.imagesFake.calls.length;
    const cover = await startAction(ctx, { type: 'render_cover', quotedUsd: 5 }, USER);
    expect(cover.outcome.status).toBe('started');
    await sheet.done;
    // Nothing of the cover was asked for before her picture was there.
    expect(paid(session.doc, from)).toEqual([paid(session.doc, from)[0]]);
    await cover.done;
    await ctx.settled();
    expect(ctx.imagesFake.calls.length - at).toBeLessThanOrEqual(2);
    expect(paid(session.doc, from).filter((t) => t === 'cover')).toHaveLength(1);
    expect(coverOutOfDate(session.doc)).toBe(false);
  });

  it('pages drawn while "Draw the characters" is still at work carry those pictures, and are not offered again', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session);
    ctx.imagesFake.behave = (async () => void (await new Promise((r) => setTimeout(r, 40)))) as never;
    const sheets = await startAction(ctx, { type: 'render_sheets', quotedUsd: 5 } as StudioAction, USER);
    const people = session.doc.cast.filter((c) => c.sheet.status === 'queued' || c.sheet.status === 'rendering').length;
    expect(people).toBeGreaterThan(0);
    const pages = await startAction(ctx, { type: 'render_pages', includeCover: true, quotedUsd: 9 } as StudioAction, USER);
    expect(pages.outcome.status).toBe('started');
    await Promise.all([sheets.done, pages.done]);
    await ctx.settled();
    expect(session.doc.pages.map((p) => p.render.status)).toEqual(session.doc.pages.map(() => 'ready'));
    expect(session.doc.pages.some((p) => isPageStale(session.doc, p))).toBe(false);
    expect(coverOutOfDate(session.doc)).toBe(false);
    const all = paid(session.doc);
    expect(new Set(all).size).toBe(all.length);
  });

  it('pages that already queued for a turn wait too: her new picture is drawn first', async () => {
    const short = plannedDoc();
    const more = Array.from({ length: 8 }, (_, i) => {
      const id = `pg_more_${i}`;
      const from = structuredClone(short.pages[i % 2]);
      return { ...from, id, n: short.pages.length + 1 + i, panels: from.panels.map((x) => ({ ...x, id: `${id}_${x.id}`, castIds: ['c_maya'], lines: x.lines.map((l) => ({ ...l, id: `${id}_${l.id}` })) })) };
    });
    const session = newSession({ ...short, pages: [...short.pages, ...more] });
    const ctx = testContext(session);
    await go(ctx, { type: 'render_sheets', quotedUsd: 5 } as StudioAction);
    const first = ctx.imagesFake.calls.length;
    let redraw: Awaited<ReturnType<typeof startAction>> | null = null;
    // Page 1 is drawn by itself, then pages go in threes: she is sent back while the first three are being painted.
    ctx.imagesFake.behave = (async (_req: unknown, i: number) => {
      if (i === first + 2) redraw = await startAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'], force: true, quotedUsd: 5 } as StudioAction, USER);
      await new Promise((r) => setTimeout(r, 40));
    }) as never;
    const pages = await startAction(ctx, { type: 'render_pages', quotedUsd: 50 } as StudioAction, USER);
    await pages.done;
    await redraw!.done;
    await ctx.settled();
    const order = paid(session.doc);
    const painted = order.slice(0, order.lastIndexOf('sheet:c_maya')).filter((t) => t.startsWith('page:'));
    expect(painted).toHaveLength(4);
    expect(session.doc.pages.every((p) => p.render.status === 'ready')).toBe(true);
    for (const p of session.doc.pages) if (!painted.includes(`page:${p.id}`)) expect(isPageStale(session.doc, p)).toBe(false);
  });

  it('that picture fails: the cover is not painted without her, nothing is charged for it, and it says why', async () => {
    const { session, ctx } = await stoppedAtCover();
    const from = paid(session.doc).length;
    ctx.imagesFake.behave = (async () => {
      await new Promise((r) => setTimeout(r, 40));
      return new Error('no');
    }) as never;
    const sheet = await startAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'], force: true, quotedUsd: 5 } as StudioAction, USER);
    const cover = await startAction(ctx, { type: 'render_cover', quotedUsd: 5 }, USER);
    expect([sheet.outcome.status, cover.outcome.status]).toEqual(['started', 'started']);
    await sheet.done;
    ctx.imagesFake.behave = undefined;
    await cover.done;
    await ctx.settled();
    expect(paid(session.doc, from)).toEqual([]);
    expect(session.doc.cover.render).toMatchObject({ status: 'failed', error: `The picture of ${session.doc.cast[0].name} has to be drawn first.` });
    expect(session.doc.workPlan).toMatchObject({ kind: 'run', status: 'proposed' });
  });

  it('Stop ends the wait: nothing more is drawn', async () => {
    const { session, ctx } = await stoppedAtCover();
    ctx.imagesFake.behave = (async () => void (await new Promise((r) => setTimeout(r, 80)))) as never;
    const sheet = await startAction(ctx, { type: 'render_sheets', characterIds: ['c_maya'], force: true, quotedUsd: 5 } as StudioAction, USER);
    const cover = await startAction(ctx, { type: 'render_cover', quotedUsd: 5 }, USER);
    expect([sheet.outcome.status, cover.outcome.status]).toEqual(['started', 'started']);
    const from = paid(session.doc).length;
    session.abort.abort();
    await Promise.all([sheet.done, cover.done]);
    await ctx.settled();
    expect(paid(session.doc, from)).not.toContain('cover');
    expect(session.doc.cover.render.status).not.toMatch(/queued|rendering/);
  });
});

describe('a draw from the board that fails', () => {
  it('leaves the card with everything that is still to draw, and Approve finishes the book', async () => {
    const { session, ctx } = await grewWhileDrawing();
    const from = paid(session.doc).length;
    ctx.imagesFake.behave = ((_req: unknown, i: number) => (failPages(i) ? new Error('no') : undefined)) as never;
    const first = ctx.imagesFake.calls.length;
    const failPages = (i: number) => i > first;
    await go(ctx, { type: 'render_pages', quotedUsd: 5 });
    ctx.imagesFake.behave = undefined;
    expect(session.doc.pages.filter((p) => p.render.status !== 'ready').length).toBeGreaterThan(0);
    expect(session.doc.workPlan).toMatchObject({ kind: 'run', status: 'proposed' });
    expect(kinds(session.doc)).toEqual(['pages', 'cover', 'ready']);
    await go(ctx, approve(session.doc.workPlan!));
    expect(session.doc.pages.map((p) => p.render.status)).toEqual(session.doc.pages.map(() => 'ready'));
    expect(session.doc.workPlan?.status).toBe('done');
    expect(paid(session.doc, from).filter((t) => t === 'cover')).toHaveLength(1);
  });

  it('the card then says what is really left to spend, not what the failed draw had set aside', async () => {
    const session = newSession(plannedDoc());
    const ctx = testContext(session, { keys: { openrouter: { key: 'sk-or-synthetic-owner', byok: true } }, prices: registryPriceBook() });
    const report = { provider: 'openrouter', status: 'reported', checkedAt: Date.now(), accountBalances: null, keyQuotaUsd: { limit: 20, remaining: 10, usage: 10 } } as const;
    Object.assign(ctx, { credit: { ownKeyBalance: async () => report } });
    await offered(ctx);
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed', left: { usd: 10 } });
    ctx.imagesFake.behave = (() => new Error('no')) as never;
    await go(ctx, { type: 'render_pages', pageIds: ['pg_1'], quotedUsd: 5 });
    expect(session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed', left: { usd: 10 } });
  });

  it('a message in the chat meanwhile leaves the card alone, so what failed is still on it', async () => {
    for (const action of [{ type: 'render_cover', quotedUsd: 5 }, { type: 'render_pages', pageIds: ['pg_2'], force: true, quotedUsd: 5 }] as StudioAction[]) {
      const { session, ctx } = await stoppedAtCover();
      const id = session.doc.workPlan!.id;
      ctx.imagesFake.behave = (async () => {
        await new Promise((r) => setTimeout(r, 40));
        return new Error('no');
      }) as never;
      const draw = await startAction(ctx, action, USER);
      const reply = await offerForReply(ctx, { before: session.doc, cards: [] });
      expect(reply).toMatchObject({ state: 'same', cards: [], ops: [] });
      await draw.done;
      await ctx.settled();
      expect(session.doc.workPlan).toMatchObject({ id, kind: 'run', status: 'proposed' });
      expect(kinds(session.doc)).toContain('cover');
      expect(openCards(session.doc)).toHaveLength(1);
    }
  });

  it('a cover that failed is still on the card, and the book is not called finished', async () => {
    const { session, ctx } = await stoppedAtCover();
    ctx.imagesFake.behave = (() => new Error('no')) as never;
    await go(ctx, { type: 'render_cover', quotedUsd: 5 });
    ctx.imagesFake.behave = undefined;
    expect(session.doc.workPlan).toMatchObject({ kind: 'run', status: 'proposed' });
    expect(kinds(session.doc)).toEqual(['cover', 'ready']);
    expect(premiereDue(session.doc)).toBe(false);
  });
});

describe('a draw asked for in the chat while that card is up', () => {
  const ask = async (tool: 'render_cover' | 'render_pages', args: Record<string, unknown>, text: string, change = false) => {
    const { session, ctx } = await stoppedAtCover();
    if (change) session.commit(withPictureMarks(session.doc, newCoat(session.doc)), { origin: 'user' });
    session.commit([{ op: 'settings', patch: { confirm: 'always' } }], { origin: 'user' });
    const before = session.doc;
    const turn = createDirectorTurn({ userText: text, drawIntent: 'explicit' });
    const found = buildDirectorTools(ctx, turn).find((t) => t.spec.function.name === tool)!;
    const said = String(await found.execute(args));
    const reply = await offerForReply(ctx, { before, cards: turn.cards, wanted: !!turn.bookAsked, aside: turn.outcome === 'started' });
    session.commit([...reply.ops, { op: 'message', msg: { id: 'm_reply', role: 'assistant', text: 'Here it is.', at: Date.now(), cards: [...turn.cards, ...reply.cards] } }]);
    return { doc: session.doc, turn, said };
  };

  it('brings that one card into the reply, with no second Approve', async () => {
    for (const [tool, text, change] of [['render_cover', 'draw the cover', false], ['render_pages', 'redraw the changed pages', true]] as const) {
      const { doc, turn, said } = await ask(tool, {}, text, change);
      expect(said).toMatch(/card comes with your reply/);
      expect(turn.outcome).toBe('gated');
      expect(doc.gate?.status).not.toBe('open');
      expect(openCards(doc).map((c) => c.type)).toEqual(['work_plan']);
      // It is the reply's own card now, priced for what is left.
      expect(doc.conversation.at(-1)!.cards?.map((c) => c.type)).toEqual(['work_plan']);
      expect(kinds(doc)).toEqual(change ? ['sheets', 'pages', 'cover', 'ready'] : ['cover', 'ready']);
    }
  });

  it('one page they named is a question of its own', async () => {
    const { doc } = await ask('render_pages', { pages: [1] }, 'draw page 1 with the new coat', true);
    expect(doc.gate).toMatchObject({ status: 'open', action: { type: 'render_pages', pageIds: ['pg_1'] } });
  });
});
