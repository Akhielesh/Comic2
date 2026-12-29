// @vitest-environment node
// Reshape the book (docs/features/comic-studio-v4.md § Reshape the book): panels are never lost, drawn pages never touched.
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Format, type Page, type Panel } from './doc';
import { applyOps, CLIENT_PATCHABLE_OPS } from './ops';
import { parseLayout } from './pageGeometry';
import { panelCountProblem } from './panelRules';
import { compositionOpFor } from './composition/change';
import { chooseCompositions } from './composition/choose';
import { applyResize, planResize, reflowBook, reflowOps } from './reshape';
import { RESHAPE_HINT_RE } from './reshapeHint';

let id = 0;
const newId = () => `new_${++id}`;
const panel = (n: number, page: number, over: Partial<Panel> = {}): Panel => ({
  id: `p${page}_${n}`, n, size: 'medium', shot: 'medium', action: `Beat ${page}.${n}.`, castIds: [], placeId: `pl_${Math.ceil(page / 2)}`,
  lines: [{ id: `l${page}_${n}`, kind: 'speech', text: 'Hold on tight.' }], ...over
});
const page = (n: number, panels = 3, over: Partial<Page> = {}): Page => ({
  id: `pg_${n}`, n, summary: `Page ${n} happens.`, layout: 'Row 1: one wide panel. Row 2: two equal panels.', turnHook: `Hook ${n}`,
  panels: Array.from({ length: panels }, (_, i) => panel(i + 1, n)), render: emptyRender(), balloons: [], ...over
});
const drawn = (n: number): Page => page(n, 3, { render: { status: 'ready', history: [], specHash: 'x', asset: { path: `art/${n}.png`, width: 10, height: 15 } } as never });
const book = (pages: Page[], format: Partial<Format> = {}): ComicDoc => {
  const doc = createEmptyDoc('d');
  return { ...doc, pages, planStatus: 'draft', format: { ...doc.format, pageCount: pages.length, ...format } };
};
const script = (pages: Page[]) => pages.flatMap((p) => p.panels.map((x) => [x.id, x.action, ...x.lines.map((l) => l.text)].join('|')));

describe('another format', () => {
  it('a comic becomes a scroll: the same panels in the same order, two to four to a segment, stacked', () => {
    const doc = book([page(1), page(2, 4), page(3, 2), page(4, 5), page(5)]);
    const flow = reflowBook(doc, { kind: 'webtoon' }, newId)!;
    expect(flow.format).toMatchObject({ kind: 'webtoon', pageAspect: '9:16' });
    expect(script(flow.pages)).toEqual(script(doc.pages));
    for (const p of flow.pages) {
      expect(p.panels.length).toBeGreaterThanOrEqual(2);
      expect(p.panels.length).toBeLessThanOrEqual(4);
      expect(parseLayout(p.layout)?.mode).toBe('stack');
      expect(p.panels.map((x) => x.n)).toEqual(p.panels.map((_, i) => i + 1));
      expect(p.summary).toBeTruthy();
    }
    expect(flow.pages.map((p) => p.n)).toEqual(flow.pages.map((_, i) => i + 1));
    expect(flow.format.pageCount ?? doc.format.pageCount).toBe(flow.pages.length);
  });

  it('a page told by its first panel ends on a whole character, with no space after it', () => {
    const long = 'x'.repeat(199);
    const flow = reflowBook(book([page(1, 6, { summary: '', panels: Array.from({ length: 6 }, (_, i) => panel(i + 1, 1, { action: i % 2 ? `${long} and more` : `${long}🎏 and more` })) })]), { kind: 'webtoon' }, newId)!;
    expect(flow.pages.length).toBeGreaterThan(1);
    for (const p of flow.pages) expect(p.summary).toBe(long);
  });

  it('cuts between scenes rather than inside one', () => {
    const scene = (pl: string, n: number, count: number) => page(n, count, { panels: Array.from({ length: count }, (_, i) => panel(i + 1, n, { placeId: pl })) });
    const flow = reflowBook(book([scene('roof', 1, 3), scene('street', 2, 3), scene('dock', 3, 3)]), { kind: 'webtoon' }, newId)!;
    for (const p of flow.pages) expect(new Set(p.panels.map((x) => x.placeId)).size).toBe(1);
  });

  it('there and back: every panel, word and id survives, and every page holds what its format allows', () => {
    const doc = book([page(1), page(2, 4), page(3, 2), page(4, 4), page(5), page(6, 2)]);
    const scroll = reflowBook(doc, { kind: 'webtoon' }, newId)!;
    const asScroll: ComicDoc = { ...doc, format: { ...doc.format, ...scroll.format }, pages: scroll.pages };
    const back = reflowBook(asScroll, { kind: 'comic' }, newId)!;
    expect(back.format).toMatchObject({ kind: 'comic', pageAspect: '2:3' });
    expect(script(back.pages)).toEqual(script(doc.pages));
    const format = { ...asScroll.format, ...back.format };
    for (const p of back.pages) expect(panelCountProblem(format, p.panels)).toBeUndefined();
    const again: ComicDoc = { ...asScroll, format, pages: back.pages };
    expect(normalizeDoc(again).pages.map((p) => p.id)).toEqual(back.pages.map((p) => p.id));
  });

  // A cleared field may stay as null where it was never set: the same page to a person and to every reader of it.
  const plain = (pages: Page[]) => JSON.parse(JSON.stringify(pages, (_k, v) => (v === null ? undefined : v)));
  const undoes = (doc: ComicDoc, to: Parameters<typeof reflowBook>[1]) => {
    const flow = reflowBook(doc, to, newId)!;
    const { forward, inverse } = reflowOps(doc, flow);
    for (const op of [...forward, ...inverse]) expect(CLIENT_PATCHABLE_OPS.has(op.op), op.op).toBe(true);
    const after = applyOps(doc, forward);
    expect(plain(after.pages)).toEqual(plain(flow.pages));
    expect(after.format.pageCount).toBe(flow.pages.length);
    expect(after.trash ?? []).toEqual(doc.trash ?? []);
    const undone = applyOps(after, inverse);
    expect(plain(undone.pages)).toEqual(plain(doc.pages));
    expect(undone.format).toEqual(doc.format);
    expect(undone.i18n).toEqual(doc.i18n);
    expect(plain(applyOps(undone, forward).pages)).toEqual(plain(after.pages));
    return { after, forward, inverse };
  };

  it('one Undo brings the comic back exactly, and Redo makes the change again', () => {
    const doc = normalizeDoc(book([page(1), page(2, 4), page(3)], { storyShape: 'horror' }));
    expect(undoes(doc, { kind: 'webtoon' }).after.format).toMatchObject({ kind: 'webtoon', storyShape: 'webtoon' });
  });

  it('Undo holds when pages go away, around drawn pages, with chapters, and for a long scroll', () => {
    const scroll = Array.from({ length: 30 }, (_, i) => page(i + 1, 2, i === 9 ? { chapterTitle: 'Low tide', continuity: { time: 'dusk' } as never } : {}));
    scroll[14] = drawn(15);
    const doc = normalizeDoc(book(scroll, { kind: 'webtoon', pageAspect: '9:16', storyShape: 'webtoon' }));
    const { after } = undoes(doc, { kind: 'comic' });
    expect(after.pages.length).toBeLessThan(30);
    expect(after.pages.filter((p) => p.chapterTitle).map((p) => p.chapterTitle)).toEqual(['Low tide']);
    expect(JSON.stringify({ ...after.pages.find((p) => p.id === 'pg_15')!, n: 15 })).toBe(JSON.stringify(doc.pages[14]));
  });

  it('pages laid out by the Director: the layout goes with the old panels or turns with the reading, and Undo brings it back', () => {
    let doc = normalizeDoc(book([page(1), page(2, 4), page(3, 5)], { layoutFamily: 'classic' }));
    for (const c of chooseCompositions(doc, {})) doc = applyOps(doc, [compositionOpFor(doc, doc.pages.find((p) => p.id === c.pageId)!, c.composition)!]);
    expect(doc.pages.every((p) => p.composition)).toBe(true);
    for (const to of [{ kind: 'webtoon' }, { readingDirection: 'rtl' }] as const) {
      const { forward, inverse } = reflowOps(doc, reflowBook(doc, to, newId)!);
      const after = applyOps(doc, forward);
      expect(script(after.pages)).toEqual(script(doc.pages));
      expect(after.pages.every((p) => !!p.composition)).toBe(!('kind' in to));
      const undone = applyOps(after, inverse);
      expect(plain(undone.pages)).toEqual(plain(doc.pages));
      expect(undone.format).toEqual(doc.format);
    }
  });

  it('a translated line keeps its translation when its panel moves', () => {
    const doc = normalizeDoc({ ...book([page(1), page(2, 4), page(3)]), i18n: { editions: { hi: { lang: 'hi', status: 'draft', lines: { l1_3: { text: 'पकड़ो' }, l3_1: { text: 'रुको' } }, balloons: {} } }, glossary: [] } } as never);
    expect(Object.keys(doc.i18n!.editions.hi.lines)).toHaveLength(2);
    const { after } = undoes(doc, { kind: 'webtoon' });
    expect(after.i18n!.editions.hi.lines).toEqual(doc.i18n!.editions.hi.lines);
  });

  it('a drawn page, and a page with balloons placed by hand, stay the very same object; the rest is arranged around them', () => {
    const lettered = page(4, 3, { balloons: [{ lineId: 'l4_1', x: 0.1, y: 0.1, w: 0.2 }] });
    const doc = book([page(1), page(2), drawn(3), lettered, page(5, 4)]);
    const flow = reflowBook(doc, { kind: 'webtoon' }, newId)!;
    const kept = flow.pages.filter((p) => p.id === 'pg_3' || p.id === 'pg_4');
    expect(JSON.stringify(kept.map(({ n: _n, ...p }) => p))).toBe(JSON.stringify([doc.pages[2], doc.pages[3]].map(({ n: _n, ...p }) => p)));
    expect(flow.kept).toEqual(kept.map((p) => p.n));
    expect(script(flow.pages)).toEqual(script(doc.pages));
  });

  it('right to left turns the sides of a layout over and moves no panel', () => {
    const doc = book([page(1, 3, { layout: 'Rows 1–2: one tall panel on the left (panel 1) beside two stacked panels on the right (panels 2–3).' }), drawn(2)]);
    const flow = reflowBook(doc, { readingDirection: 'rtl' }, newId)!;
    expect(flow.pages[0].layout).toBe('Rows 1–2: one tall panel on the right (panel 1) beside two stacked panels on the left (panels 2–3).');
    expect(flow.pages[1]).toBe(doc.pages[1]);
    expect(flow.pages.map((p) => p.id)).toEqual(['pg_1', 'pg_2']);
    undoes(normalizeDoc(doc), { readingDirection: 'rtl' });
  });

  it('nothing to change is null', () => expect(reflowBook(book([page(1)]), { kind: 'comic' }, newId)).toBeNull());
});

describe('another length', () => {
  it('longer: empty pages go where they were asked for, and every other page is the same object', () => {
    const doc = book([drawn(1), drawn(2), page(3)]);
    const change = planResize(doc, 5, newId, 2)!;
    if (change.kind !== 'longer') throw new Error(change.kind);
    const pages = applyResize(doc.pages, change);
    expect(pages.map((p) => p.id)).toEqual(['pg_1', 'pg_2', ...change.fresh.map((p) => p.id), 'pg_3']);
    expect(pages.map((p) => p.n)).toEqual([1, 2, 3, 4, 5]);
    expect(pages[0]).toBe(doc.pages[0]);
    expect(pages[1]).toBe(doc.pages[1]);
  });

  it('shorter: takes from the longest stretch that is not drawn, keeps the ending, and says which pages carry the beats', () => {
    const doc = book([drawn(1), page(2), drawn(3), page(4, 4), page(5, 2), page(6, 3)]);
    const change = planResize(doc, 5, newId)!;
    expect(change).toEqual({ kind: 'shorter', out: ['pg_5'], rewrite: ['pg_4', 'pg_6'] });
    // A page drawn while the writer worked is not taken out.
    const meanwhile = doc.pages.map((p) => (p.id === 'pg_5' ? drawn(5) : p));
    expect(applyResize(meanwhile, change as never)).toHaveLength(6);
  });

  it('never below the drawn pages', () => {
    expect(planResize(book([drawn(1), drawn(2), drawn(3), page(4)]), 2, newId)).toEqual({ kind: 'held', least: 3 });
  });

  it('the length it has is no change', () => expect(planResize(book([page(1), page(2)]), 2, newId)).toBeNull());
});

describe('what asks for it', () => {
  it.each(['make it a webtoon', 'Turn this into a manga', 'can this be a picture book instead, as a storybook', 'make it longer', 'make the story a bit shorter', 'add 4 more pages', 'cut it to 6 pages', 'I want it to read right to left', 'make it 12 pages'])('%s', (text) => expect(RESHAPE_HINT_RE.test(text)).toBe(true));
  it.each(['make page 2 darker', 'shorten that line', 'make the title bigger', 'swap panels 1 and 2', 'draw all the pages', 'delete page 4'])('not: %s', (text) => expect(RESHAPE_HINT_RE.test(text)).toBe(false));
});
