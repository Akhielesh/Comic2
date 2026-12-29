// @vitest-environment node
// Undo after the whole comic changed shape (docs/features/comic-studio-v4.md § Reshape the book): the document comes back
// exactly as it was, whichever Undo is pressed: "undo that" in the chat, the row under the reply, the studio's own.
import { describe, expect, it } from 'vitest';
import { emptyRender, normalizeDoc, type AspectRatio, type ComicDoc, type ComicKind, type Format, type Page, type Panel } from '../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../shared/comic/ops.js';
import { COMPOSITIONS, isCellsEntry, suitsAspect, suitsKind } from '../../../shared/comic/composition/catalog.js';
import { chooseCompositions } from '../../../shared/comic/composition/choose.js';
import { compositionOpFor } from '../../../shared/comic/composition/change.js';
import { receiptItemState } from '../../../shared/comic/receipt.js';
import { STRUCTURE_ITEM } from '../../../shared/comic/structure/card.js';
import { flowOutdated } from '../../../shared/comic/undo.js';
import { undoIntent } from './intents.js';
import { sanitizePatchOps } from './jobs.js';
import { newSession, plannedDoc, scriptedLlm, testContext } from './orchestrator.fakes.js';
import { turnReceipt, watchTurnCommits } from './receipts.js';
import { buildTurnToolset, createDirectorTurn } from './tools.js';
import { toolGroups } from './tools/index.js';

const CLIENT_BATCH = 200;
const SHAPES: Record<ComicKind, AspectRatio> = { comic: '2:3', manga: '2:3', webtoon: '9:16', strip: '4:1', storybook: '4:3' };
const KINDS = Object.keys(SHAPES) as ComicKind[];

const panel = (page: number, k: number): Panel => ({
  id: `pn_${page}_${k}`, n: k, size: k === 1 ? 'wide' : 'medium', shot: 'medium', action: `Maya passes stall ${page}.${k}. She looks back.`, castIds: [],
  placeId: 'pl_market', lines: [{ id: `ln_${page}_${k}`, kind: 'speech', text: `Hold on tight, ${page}.${k}.` }]
});
const page = (n: number, per: number, over: Partial<Page> = {}): Page => ({
  id: `pg_${n}`, n, summary: `Beat ${n}: the market wakes up. Maya runs.`, layout: 'Row 1: one wide panel. Row 2: two equal panels.', turnHook: `Who follows her on page ${n}?`,
  panels: Array.from({ length: per }, (_, k) => panel(n, k + 1)), render: emptyRender(), balloons: [], ...over
});
const picture = (n: number): Page['render'] => ({ status: 'ready', history: [], specHash: 'x', asset: { path: `u/user-1/p/proj-1/img/${n}.webp`, source: 'generated', at: 1, w: 1024, h: 1536 } }) as never;

const book = (pages: Page[], format: Partial<Format> = {}): ComicDoc => {
  const doc = plannedDoc();
  return normalizeDoc({
    ...doc, pages, planStatus: 'approved', format: { ...doc.format, pageCount: pages.length, ...format },
    scenes: [{ id: 'sc_1', name: 'The night market' }],
    i18n: { editions: { hi: { lang: 'hi', status: 'draft', register: 'everyday', lines: { ln_1_1: { text: 'पकड़ो', status: 'machine', at: 1 }, ln_3_2: { text: 'रुको', status: 'machine', at: 1 } }, balloons: {} } }, glossary: [] }
  } as never);
};
/** Everything a page can carry: chapters, notes, continuity, a drawn page, a lettered one, a failed one. */
const mixed = (kind: ComicKind, count = 8, per = 3): ComicDoc => {
  const pages = Array.from({ length: count }, (_, i) => page(i + 1, per));
  pages[0] = { ...pages[0], chapterTitle: 'Low tide', continuity: { sceneId: 'sc_1', notes: ['Her sleeve is torn.'], by: 'user' } };
  pages[2] = { ...pages[2], readerNote: 'I drew this stall from memory.' };
  pages[3] = { ...pages[3], render: picture(4) };
  pages[5] = { ...pages[5], balloons: [{ lineId: 'ln_6_1', x: 0.1, y: 0.1, w: 0.2 }] };
  pages[6] = { ...pages[6], render: { status: 'failed', history: [], error: 'The picture could not be drawn.', attempts: 2, updatedAt: 1, errorDetail: { code: 'PROVIDER', at: 1, text: 'timed out' } } as never };
  return book(pages, { kind, pageAspect: SHAPES[kind], readingDirection: kind === 'manga' ? 'rtl' : 'ltr' });
};
const plain = (kind: ComicKind, count: number, per: number) =>
  book(Array.from({ length: count }, (_, i) => page(i + 1, per)), { kind, pageAspect: SHAPES[kind], readingDirection: kind === 'manga' ? 'rtl' : 'ltr' });

/** The whole comic, without the chat and the clock. */
const comicOf = (doc: ComicDoc) => {
  const { rev: _rev, updatedAt: _at, conversation: _chat, ...comic } = doc as ComicDoc & { rev?: number };
  return JSON.parse(JSON.stringify(comic)) as Record<string, unknown>;
};
const panelIds = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.map((x) => x.id));

type Args = { kind?: ComicKind; aspect?: AspectRatio; readingDirection?: 'ltr' | 'rtl' };
/** One Director turn that reshapes the comic, with its reply and receipt in the chat. */
const reshape = async (doc: ComicDoc, args: Args) => {
  const session = newSession(doc);
  const ctx = testContext(session, { llm: scriptedLlm({}) });
  const turn = createDirectorTurn({ attachments: [], userText: 'turn the whole comic into a webtoon' });
  const watch = watchTurnCommits(session);
  const tool = buildTurnToolset(ctx, turn, toolGroups()).tools.find((t) => t.spec.function.name === 'reshape_book')!;
  const before = session.doc;
  let stack: { forward?: DocOp[]; inverse?: DocOp[] } | undefined;
  const off = session.subscribe((e) => {
    if (e.type === 'ops' && e.undo) stack = e.undo;
  });
  const said = String(await watch.during(() => tool.execute({ ...args, confirm: true }) as Promise<string>));
  off();
  watch.stop();
  const receipt = turnReceipt(watch, { doc: session.doc, steps: [], voice: 'balanced' });
  session.commit([{ op: 'message', msg: { id: 'm_reshape', role: 'assistant', text: said, at: 1, ...(receipt ? { receipt } : {}) } } as never], { origin: 'director' });
  /** What a tab sends for a press: at most 200 ops a request, each through the server's checks. */
  const press = (ops: DocOp[]) => {
    for (let i = 0; i < ops.length; i += CLIENT_BATCH) session.commit(sanitizePatchOps(session.doc, ops.slice(i, i + CLIENT_BATCH), { userId: 'user-1', caps: ctx.caps!, rating: 'PG-13', now: 2 } as never), { origin: 'user' });
  };
  return { session, before, after: session.doc, said, receipt, stack: stack!, press };
};
type Reshaped = Awaited<ReturnType<typeof reshape>>;

/** Each way to take it back. */
const WAYS: Record<string, (t: Reshaped) => void> = {
  'saying "undo that"': (t) => {
    const answer = undoIntent(t.session.doc, 'undo that');
    expect(answer?.ops, answer?.reply).toBeTruthy();
    t.session.commit(answer!.ops!, { origin: 'director', label: 'Undid' });
  },
  "the reply's row": (t) => {
    const live = t.receipt!.items.filter((i) => receiptItemState(t.session.doc, i) === 'live');
    expect(live.map((i) => i.id)).toEqual([STRUCTURE_ITEM]);
    t.press(live[0].undo!);
    expect(receiptItemState(t.session.doc, live[0])).toBe('undone');
  },
  "the studio's own Undo": (t) => t.press(t.stack.inverse!)
};
const PAIRS = KINDS.flatMap((from) => KINDS.filter((to) => to !== from).map((to) => [from, to] as const));

describe.each(Object.entries(WAYS))('undo after a reshape, by %s', (_way, undo) => {
  it.each(PAIRS)('%s to %s: drawn, lettered, failed and undrawn pages all come back as they were', async (from, to) => {
    const t = await reshape(mixed(from), { kind: to });
    expect(t.after.format.kind).toBe(to);
    expect(panelIds(t.after)).toEqual(panelIds(t.before));
    expect(t.said).toContain('with Undo');
    undo(t);
    expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
  });

  it.each([['comic', { aspect: '1:1' }], ['comic', { readingDirection: 'rtl' }], ['webtoon', { aspect: '1:4' }], ['storybook', { aspect: '3:4' }], ['strip', { aspect: '16:9' }], ['manga', { kind: 'comic', readingDirection: 'rtl' }]] as [ComicKind, Args][])('%s at %o', async (from, args) => {
    const t = await reshape(mixed(from), args);
    expect(comicOf(t.after)).not.toEqual(comicOf(t.before));
    undo(t);
    expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
  });

  it.each([[4, 5, 'comic', 'webtoon'], [12, 5, 'comic', 'webtoon'], [20, 5, 'comic', 'webtoon'], [30, 5, 'comic', 'webtoon'], [40, 1, 'storybook', 'comic'], [12, 1, 'webtoon', 'comic'], [10, 2, 'webtoon', 'comic'], [40, 2, 'webtoon', 'comic'], [9, 1, 'webtoon', 'manga']] as [number, number, ComicKind, ComicKind][])(
    '%i pages of %i, %s to %s',
    async (count, per, from, to) => {
      const t = await reshape(plain(from, count, per), { kind: to });
      expect(t.after.pages.length).not.toBe(count);
      undo(t);
      expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
    }
  );

  it.each(['webtoon', 'manga'] as const)('pages laid out by the Director, to a %s and back', async (kind) => {
    let doc = plain('comic', 5, 4);
    doc = { ...doc, format: { ...doc.format, layoutFamily: 'classic', layoutVariety: 'varied' } };
    for (const c of chooseCompositions(doc, {})) doc = applyOps(doc, [compositionOpFor(doc, doc.pages.find((p) => p.id === c.pageId)!, c.composition)!]);
    expect(doc.pages.every((p) => p.composition)).toBe(true);
    const t = await reshape(normalizeDoc(doc), { kind });
    undo(t);
    expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
  });

  it('a page added and not filled yet comes back too', async () => {
    const doc = plain('comic', 4, 3);
    const t = await reshape(book([...doc.pages.slice(0, 2), page(9, 0, { layout: 'Row 1: one tall panel on the left, two on the right.', summary: 'To come.' }), ...doc.pages.slice(2)].map((p, i) => ({ ...p, n: i + 1 })), { kind: 'comic', pageAspect: '2:3' }), { kind: 'manga', readingDirection: 'rtl' });
    undo(t);
    expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
  });

  it('words rewritten in the meantime stay, on the page their panel came from', async () => {
    const t = await reshape(mixed('comic'), { kind: 'webtoon' });
    const moved = t.after.pages.find((p) => p.panels.some((x) => x.id === 'pn_5_3'))!;
    t.session.commit([{ op: 'line', pageId: moved.id, panelId: 'pn_5_3', id: 'ln_5_3', patch: { text: 'Not today.' } }], { origin: 'user' });
    undo(t);
    const wanted = comicOf(applyOps(t.before, [{ op: 'line', pageId: 'pg_5', panelId: 'pn_5_3', id: 'ln_5_3', patch: { text: 'Not today.' } }]));
    expect(comicOf(t.session.doc)).toEqual(wanted);
  });
});

describe('what a person did since is never taken away', () => {
  const since: Record<string, (doc: ComicDoc) => DocOp[]> = {
    'a new panel': (doc) => [{ op: 'panel_add', pageId: doc.pages[0].id, panel: { ...panel(9, 9), id: 'pn_mine' } }],
    'a new page': () => [{ op: 'page_insert', id: 'pg_mine', after: 1, patch: { summary: 'My page.' } }],
    'a page drawn': (doc) => [{ op: 'render', target: { kind: 'page', id: doc.pages[0].id }, patch: { status: 'ready', asset: picture(99).asset } } as never],
    'a page being drawn': (doc) => [{ op: 'render', target: { kind: 'page', id: doc.pages[0].id }, patch: { status: 'rendering' } } as never],
    'balloons placed': (doc) => [{ op: 'balloons', pageId: doc.pages[0].id, balloons: [{ lineId: 'ln_1_1', x: 0.2, y: 0.2, w: 0.3 }] }],
    'a page deleted': (doc) => [{ op: 'page_delete', id: doc.pages[0].id, deletedAt: 3 }],
    'the pages in another order': (doc) => [{ op: 'pages_reorder', order: doc.pages.map((p) => p.id).reverse() }],
    'new words for a page': (doc) => [{ op: 'page', id: doc.pages[0].id, patch: { summary: 'I wrote this one.' } }]
  };
  const regrouped = () => reshape(mixed('webtoon', 12, 2), { kind: 'comic' });

  it.each(Object.keys(since))('%s: the row says it changed since, and nothing moves', async (what) => {
    const t = await regrouped();
    expect(t.after.pages[0].panels.length).toBeGreaterThan(2);
    t.session.commit(since[what](t.session.doc), { origin: 'user' });
    const now = comicOf(t.session.doc);
    expect(t.receipt!.items.map((i) => receiptItemState(t.session.doc, i))).toEqual(['changed']);
    expect(undoIntent(t.session.doc, 'undo that')?.ops).toBeUndefined();
    expect(comicOf(t.session.doc)).toEqual(now);
  });

  it.each(['a new panel', 'a new page', 'a page drawn', 'a page being drawn', 'balloons placed', 'a page deleted'])("%s: the studio's own Undo changes nothing either, not half of it", async (what) => {
    const t = await regrouped();
    t.session.commit(since[what](t.session.doc), { origin: 'user' });
    const now = comicOf(t.session.doc);
    expect(comicOf(applyOps(t.session.doc, t.stack.inverse!))).toEqual(now);
  });
});

it("a page drawn since a new format that moved no panel: the studio's Undo says so, and does not pass over it", async () => {
  const t = await reshape(plain('comic', 4, 3), { kind: 'webtoon' });
  expect(t.after.pages.map((p) => [p.id, p.panels.length])).toEqual(t.before.pages.map((p) => [p.id, p.panels.length]));
  expect(t.after.pages[0].layout).not.toBe(t.before.pages[0].layout);
  expect(flowOutdated(t.session.doc, t.stack.inverse!)).toBe(false);
  t.session.commit([{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: picture(99).asset } } as never], { origin: 'user' });
  const now = comicOf(t.session.doc);
  expect(flowOutdated(t.session.doc, t.stack.inverse!)).toBe(true);
  expect(comicOf(applyOps(t.session.doc, t.stack.inverse!))).toEqual(now);
  // Taken back already, then drawn: there is nothing left to undo, so nothing to refuse.
  const drawn = applyOps(t.before, [{ op: 'render', target: { kind: 'page', id: 'pg_1' }, patch: { status: 'ready', asset: picture(99).asset } } as never]);
  expect(flowOutdated(drawn, t.stack.inverse!)).toBe(false);
});

it('a page that only took a new layout: a panel added since stops the Undo, a page rewritten since keeps its words', async () => {
  const t = await reshape(mixed('comic'), { kind: 'webtoon' });
  expect(t.after.pages[0].panels).toHaveLength(3);
  const added = applyOps(t.session.doc, [{ op: 'panel_add', pageId: 'pg_1', panel: { ...panel(9, 9), id: 'pn_mine' } }]);
  expect(receiptItemState(added, t.receipt!.items[0])).toBe('changed');
  const told = applyOps(t.session.doc, [{ op: 'page', id: 'pg_1', patch: { summary: 'I wrote this one.' } }]);
  expect(receiptItemState(told, t.receipt!.items[0])).toBe('live');
  expect(comicOf(applyOps(told, t.receipt!.items[0].undo!))).toEqual(comicOf(applyOps(t.before, [{ op: 'page', id: 'pg_1', patch: { summary: 'I wrote this one.' } }])));
});

it('Redo makes the same change again, and a second Undo takes it back again', async () => {
  const t = await reshape(mixed('comic'), { kind: 'webtoon' });
  t.press(t.stack.inverse!);
  t.press(t.stack.forward!);
  expect(comicOf(t.session.doc)).toEqual(comicOf(t.after));
  t.press(t.stack.inverse!);
  expect(comicOf(t.session.doc)).toEqual(comicOf(t.before));
});

it('forty pages with plenty written about each still have their one Undo in the chat', async () => {
  const words = (n: number) => 'Maya runs through the market while the rain keeps falling on stall after stall. '.repeat(20).slice(0, n).trim();
  const pages = Array.from({ length: 40 }, (_, i) => page(i + 1, 2, { summary: words(600), layout: words(300), turnHook: words(200), continuity: { sceneId: 'sc_1', notes: [words(200), words(150)], by: 'writer' } }));
  const t = await reshape(book(pages, { kind: 'comic', pageAspect: '2:3' }), { kind: 'webtoon' });
  expect(t.said).toContain('with Undo');
  const stored = normalizeDoc(JSON.parse(JSON.stringify(t.session.doc)) as ComicDoc);
  const answer = undoIntent(stored, 'undo that')!;
  expect(comicOf(applyOps(stored, answer.ops!))).toEqual(comicOf(t.before));
});

it('the comic is saved and opened again before the Undo', async () => {
  const t = await reshape(mixed('webtoon', 12, 2), { kind: 'comic' });
  const opened = normalizeDoc(JSON.parse(JSON.stringify(t.session.doc)) as ComicDoc);
  const row = opened.conversation.at(-1)!.receipt!.items[0];
  expect(receiptItemState(opened, row)).toBe('live');
  expect(comicOf(normalizeDoc(applyOps(opened, row.undo!)))).toEqual(comicOf(t.before));
});

it('pages with framed layouts, saved and opened again: the row still takes the new format back', async () => {
  const entries = COMPOSITIONS.filter((c) => c.panels === 3 && isCellsEntry(c) && suitsKind(c, 'comic') && suitsAspect(c, 2 / 3));
  let doc = plain('comic', entries.length, 3);
  doc = normalizeDoc({ ...doc, format: { ...doc.format, lettering: 'overlay' } });
  for (const [i, c] of entries.entries()) {
    const op = compositionOpFor(doc, doc.pages[i], { v: 1, id: c.id, by: 'person' });
    if (op) doc = applyOps(doc, [op]);
  }
  expect(doc.pages.some((p) => p.panels.some((x) => x.frame))).toBe(true);
  // What a layout puts on a page is what a saved comic opens with.
  expect(comicOf(normalizeDoc(doc)).pages).toEqual(comicOf(doc).pages);
  const t = await reshape(normalizeDoc(doc), { aspect: '4:5' });
  const opened = normalizeDoc(JSON.parse(JSON.stringify(t.session.doc)) as ComicDoc);
  const row = opened.conversation.at(-1)!.receipt!.items[0];
  expect(receiptItemState(opened, row)).toBe('live');
  expect(comicOf(applyOps(opened, row.undo!))).toEqual(comicOf(t.before));
});
