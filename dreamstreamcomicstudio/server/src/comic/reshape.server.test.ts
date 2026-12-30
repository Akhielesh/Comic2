// @vitest-environment node
// reshape_book (docs/features/comic-studio-v4.md § Reshape the book), through the Director's tool. Fakes only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyRender, pageSpecHash, type Card, type ComicDoc, type Page } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { writeAgainOf } from '../../../shared/comic/planAsk.js';
import { planPages, runAction, sanitizePatchOps } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { buildTurnToolset, createDirectorTurn } from './tools.js';
import { toolGroups } from './tools/index.js';
import type { LlmRequest } from './types.js';
import { offerForReply } from './workPlan.js';

const panels = (n: number, count = 3): Page['panels'] => Array.from({ length: count }, (_, i) => ({ id: `pn_${n}_${i}`, n: i + 1, size: 'medium', shot: 'medium', action: `Maya passes stall ${n}.${i + 1}.`, castIds: [], lines: [] }));
const book = (count: number, drawnTo = 0): ComicDoc => {
  const doc = plannedDoc();
  doc.pages = Array.from({ length: count }, (_, i): Page => ({ id: `pg_${i + 1}`, n: i + 1, summary: `Beat ${i + 1}.`, layout: '', panels: panels(i + 1), render: emptyRender(), balloons: [] }));
  doc.format = { ...doc.format, pageCount: count };
  for (const p of doc.pages.slice(0, drawnTo)) p.render = { status: 'ready', history: [], specHash: pageSpecHash(doc, p), asset: { path: `art/${p.n}.png`, width: 10, height: 15 } } as never;
  doc.planStatus = 'approved';
  return doc;
};
const written = (ns: number[]) => () => {
  const json = { pages: ns.map((n) => ({ n, summary: `New beat ${n}.`, layout: '', turnHook: '', panels: [1, 2, 3].map((i) => ({ n: i, size: 'medium', shot: i === 1 ? 'wide' : 'medium', angle: '', action: `Maya climbs ${n}.${i}.`, castIds: [], placeId: '', mood: '', lines: [] })) })), newCast: [] };
  return { json, text: JSON.stringify(json) };
};
const scene = (doc: ComicDoc, said: string, writer: (() => { json: unknown; text: string })[] = []) => {
  const llm = scriptedLlm({ writer });
  const session = newSession(doc);
  const ctx = testContext(session, { llm });
  const turn = createDirectorTurn({ attachments: [], userText: said });
  const tool = () => buildTurnToolset(ctx, turn, toolGroups()).tools.find((t) => t.spec.function.name === 'reshape_book');
  return { llm, session, ctx, turn, tool, asked: (i = 0) => (llm.calls[i] as LlmRequest).messages.map((m) => String(m.content)).join('\n\n') };
};
const bytes = (pages: Page[], ids: string[]) => ids.map((id) => JSON.stringify(pages.find((p) => p.id === id)));

beforeEach(() => vi.stubEnv('COMIC_BOOK_LENGTH', 'all'));
afterEach(() => vi.unstubAllEnvs());

describe('make it a webtoon', () => {
  it('regroups the plan at once, free, with no model call', async () => {
    const t = scene(book(5), 'make it a webtoon');
    const reply = await t.tool()!.execute({ kind: 'webtoon' });
    expect(reply).toContain('Done: a webtoon at 9:16');
    expect(t.session.doc.format).toMatchObject({ kind: 'webtoon', pageCount: t.session.doc.pages.length });
    expect(t.session.doc.pages.flatMap((p) => p.panels.map((x) => x.id))).toEqual(book(5).pages.flatMap((p) => p.panels.map((x) => x.id)));
    expect(t.llm.calls).toHaveLength(0);
    expect(t.session.doc.gate).toBeFalsy();
  });

  it('with a new length too, it promises an Undo only until that length is there', async () => {
    const t = scene(book(4), 'make it a webtoon and longer', [written([5, 6])]);
    const reply = await t.tool()!.execute({ kind: 'webtoon', length: 'longer' });
    expect(t.session.doc.pages.length).toBeGreaterThan(4);
    expect(reply).toContain('with Undo until the length changes');
  });

  it('asks first when drawn pages would no longer match, and never touches their pictures', async () => {
    const t = scene(book(5, 2), 'turn this into a webtoon');
    const before = bytes(t.session.doc.pages, ['pg_1', 'pg_2']);
    expect(await t.tool()!.execute({ kind: 'webtoon' })).toMatch(/^Not changed yet\. Pages 1 and 2 would keep the picture/);
    expect(t.session.doc.format.kind).toBe('comic');
    const reply = await t.tool()!.execute({ kind: 'webtoon', confirm: true });
    expect(reply).toMatch(/Pages 1 and 2 kept the picture and are out of date/);
    expect(bytes(t.session.doc.pages, ['pg_1', 'pg_2'])).toEqual(before);
    expect(t.llm.calls).toHaveLength(0);
  });
});

describe('and back', () => {
  it('its Undo is one the page can send, and gives the comic back', async () => {
    const t = scene(book(9, 1), 'turn this into a webtoon');
    const before = t.session.doc;
    const sent: { forward?: DocOp[]; inverse?: DocOp[] }[] = [];
    t.session.subscribe((e) => { if (e.type === 'ops' && e.undo) sent.push(e.undo); });
    await t.tool()!.execute({ kind: 'webtoon', confirm: true });
    expect(sent).toHaveLength(1);
    const admin = { userId: 'u1', caps: { ...t.ctx.caps, admin: true }, rating: 'PG-13', now: Date.now() } as never;
    // As the browser sends it: through the same checks as any edit, two hundred at a time.
    const undone = applyOps(t.session.doc, sanitizePatchOps(t.session.doc, sent[0].inverse!, admin));
    expect(undone.format).toEqual(before.format);
    expect(undone.pages.map((p) => [p.id, p.n, p.summary, p.layout, p.panels.map((x) => x.id)])).toEqual(before.pages.map((p) => [p.id, p.n, p.summary, p.layout, p.panels.map((x) => x.id)]));
    expect(JSON.stringify(undone.pages[0])).toBe(JSON.stringify(before.pages[0]));
    const again = applyOps(undone, sanitizePatchOps(undone, sent[0].forward!, admin));
    expect(again.pages.map((p) => p.id)).toEqual(t.session.doc.pages.map((p) => p.id));
  });
});

describe('make it longer', () => {
  it('writes only the new pages; the others stay byte for byte, and one Approve waits for the pages still to draw', async () => {
    const t = scene(book(4, 3), 'make it longer, 6 pages', [written([5, 6])]);
    const ids = ['pg_1', 'pg_2', 'pg_3', 'pg_4'];
    const before = bytes(t.session.doc.pages, ids);
    const was = t.session.doc;
    const reply = await t.tool()!.execute({ pages: 6, what: 'They reach the lighthouse.' });
    expect(t.llm.calls).toHaveLength(1);
    expect(t.asked()).toContain('TASK: Write the new pages 5, 6.');
    expect(t.asked()).toContain('FIXED PAGES');
    expect(t.asked()).toContain('They reach the lighthouse.');
    const doc = t.session.doc;
    expect(doc.pages).toHaveLength(6);
    expect(doc.format.pageCount).toBe(6);
    expect(bytes(doc.pages, ids)).toEqual(before);
    expect(doc.pages[5].summary).toBe('New beat 6.');
    expect(reply).toContain('Added pages 5–6. The comic has 6 pages now. Every other page is exactly as it was.');
    // Nothing is drawn: one approval, for page 4 and the two new ones, on the Book card this reply ends on.
    expect(doc.planStatus).toBe('draft');
    expect(doc.pages.slice(3).every((p) => p.render.status === 'none')).toBe(true);
    expect(doc.gate ?? null).toBeNull();
    const offer = await offerForReply(t.ctx, { before: was, cards: t.turn.cards, planned: t.turn.plannedThisTurn });
    expect(offer.state).toBe('offered');
    t.session.commit(offer.ops);
    expect(t.session.doc.workPlan).toMatchObject({ kind: 'book', status: 'proposed' });
    expect(t.session.doc.workPlan!.steps.find((s) => s.kind === 'pages')).toMatchObject({ count: 3 });
    expect(t.ctx.imagesFake.calls).toHaveLength(0);
  });

  it('puts them where they were asked for', async () => {
    const t = scene(book(4, 4), 'add 1 more pages after page 2', [written([3])]);
    await t.tool()!.execute({ pages: 5, after: 2 });
    expect(t.session.doc.pages.map((p) => p.summary)).toEqual(['Beat 1.', 'Beat 2.', 'New beat 3.', 'Beat 3.', 'Beat 4.']);
  });

  it('many new pages are written in order: the second batch reads the first', async () => {
    const t = scene(book(2, 2), 'make it 10 pages', [written([3, 4, 5, 6, 7]), written([8, 9, 10])]);
    await t.tool()!.execute({ pages: 10 });
    expect(t.llm.calls).toHaveLength(2);
    expect(t.asked(1)).toContain('New beat 7.');
    expect(t.session.doc.pages).toHaveLength(10);
  });

  it('says it when a number was capped', async () => {
    const t = scene(book(38, 1), 'make it 60 pages', [written([39, 40])]);
    expect(await t.tool()!.execute({ pages: 60 })).toMatch(/^Comics here go up to 40 pages, so I set 40\. /);
    expect(t.session.doc.pages).toHaveLength(40);
  });

  it('a failed writer leaves the comic exactly as it was', async () => {
    const t = scene(book(4, 2), 'make it longer', [() => ({ json: null, text: 'no' }), () => ({ json: null, text: 'no' })]);
    const before = JSON.stringify(t.session.doc.pages);
    expect(await t.tool()!.execute({ pages: 6 })).toMatch(/^Error: /);
    expect(JSON.stringify(t.session.doc.pages)).toBe(before);
    expect(t.session.doc.planStatus).toBe('approved');
  });
});

describe('make it shorter', () => {
  it('brings undrawn pages together; what is taken out goes to Media → Deleted and drawn pages stay', async () => {
    const t = scene(book(6, 2), 'cut it to 5 pages', [written([3, 4, 5])]);
    const before = bytes(t.session.doc.pages, ['pg_1', 'pg_2']);
    // Every page still to be drawn is written again, so it waits on its one button. Nothing is written or spent yet.
    const asked = await t.tool()!.execute({ pages: 5 });
    expect(asked).toMatch(/^Not written yet/);
    expect(t.llm.calls).toHaveLength(0);
    expect(t.session.doc.pages).toHaveLength(6);
    expect(t.turn).toMatchObject({ gated: true, outcome: 'gated', paidText: 0 });
    const card = t.turn.cards.find((c) => writeAgainOf(c)) as Extract<Card, { type: 'notice' }>;
    expect(card.text).toBe('This writes pages 3, 4, 5 and 6 again, so your comic is 5 pages. Pages 1 and 2 stay exactly as drawn. I keep the old ones, so you can bring them back for free.');
    expect(card.fixes![0].label).toBe('Make it 5 pages');
    await runAction(t.ctx, writeAgainOf(card)!, { confirmed: true, origin: 'user' });
    const reply = t.session.doc.conversation.at(-1)!.text;
    expect(t.asked()).toContain('this beat has lost its page');
    expect(t.session.doc.pages).toHaveLength(5);
    expect(bytes(t.session.doc.pages, ['pg_1', 'pg_2'])).toEqual(before);
    expect(t.session.doc.trash).toHaveLength(1);
    expect(reply).toContain('Media → Deleted');
    expect(reply).toContain('This replaced your 6-page plan. I kept it.');
    expect(t.session.doc.keptPlan).toMatchObject({ pageCount: 6 });
  });

  it('never drops a drawn page: it says how short the comic can be, and spends nothing', async () => {
    const t = scene(book(5, 4), 'make it 2 pages');
    expect(await t.tool()!.execute({ pages: 2 })).toContain('4 pages at the shortest');
    expect(t.session.doc.pages).toHaveLength(5);
    expect(t.llm.calls).toHaveLength(0);
  });
});

describe('the switch (COMIC_BOOK_LENGTH)', () => {
  it('off: the format still works, a length is not offered, and a plan over drawn pages is refused as before', async () => {
    vi.stubEnv('COMIC_BOOK_LENGTH', 'off');
    const t = scene(book(4, 2), 'make it a webtoon');
    expect(JSON.stringify(t.tool()!.spec)).not.toContain('"pages"');
    const doc = book(4, 2);
    doc.format.pageCount = 6;
    const session = newSession(doc);
    const out = await planPages(testContext(session, { llm: t.llm }), {});
    expect(out).toMatchObject({ status: 'blocked', code: 'CONFLICT' });
    expect(t.llm.calls).toHaveLength(0);
  });

  it('is offered only when the words ask for the whole comic', () => {
    expect(scene(book(4), 'make page 2 darker').tool()).toBeUndefined();
    expect(scene(book(4), 'make it longer').tool()).toBeDefined();
  });
});
