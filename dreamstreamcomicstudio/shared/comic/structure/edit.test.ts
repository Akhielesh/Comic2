// Changing the structure in words (structure/edit.ts): every edit, its exact Undo, the words it must never lose, the
// limits, right-to-left books, drawn pages and pages drawing now. Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel, type PanelSize } from '../doc';
import { applyOps } from '../ops';
import { inverseOps, isUndoable, sameWire } from '../undo';
import { effectiveLayout, layoutPanelCount, panelBoxesFor, parseLayout } from '../pageGeometry';
import { lostWords, pageStamp, planStructure, type StructureEdit, type StructurePlan } from './edit';

const NOW = 1_700_000_000_000;

const panelsOf = (pageN: number, count: number, linesEach = 1): Panel[] =>
  Array.from({ length: count }, (_, k): Panel => ({
    id: `pn_${pageN}_${k + 1}`,
    n: k + 1,
    size: (k === 0 && count === 3 ? 'wide' : 'medium') as PanelSize,
    shot: k === 0 ? 'wide' : 'medium',
    action: `Beat ${pageN}.${k + 1}`,
    castIds: ['c_mia'],
    lines: Array.from({ length: linesEach }, (_, i) => ({ id: `l_${pageN}_${k + 1}_${i + 1}`, kind: 'speech' as const, speakerId: 'c_mia', text: `Words ${pageN}.${k + 1}.${i + 1}` }))
  }));

const bookOf = (counts: readonly number[] = [3, 4, 3, 2], opts: { linesEach?: number; family?: boolean; rtl?: boolean; translated?: boolean } = {}): ComicDoc => {
  const doc = createEmptyDoc('doc_structure', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: counts.length, pageAspect: '2:3', readingDirection: opts.rtl ? 'rtl' : 'ltr', ...(opts.family ? { layoutFamily: 'classic' as const, layoutVariety: 'varied' as const } : {}) };
  doc.cast = [{ id: 'c_mia', name: 'Mia', kind: 'person', tier: 'main', look: { summary: 'red coat' }, refs: [], sheet: emptyRender() } as unknown as ComicDoc['cast'][number]];
  doc.pages = counts.map((c, i) => ({ id: `pg_${i + 1}`, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, c, opts.linesEach ?? 1), render: emptyRender(), balloons: [] }) as unknown as Page);
  if (!opts.translated) return doc;
  const lines = doc.pages.flatMap((p) => p.panels.flatMap((panel) => panel.lines));
  return applyOps(doc, [
    { op: 'edition', lang: 'fr', patch: {} } as never,
    ...lines.map((l) => ({ op: 'translation' as const, lang: 'fr', lineId: l.id, patch: { text: `FR ${l.text}`, status: 'edited' as const, sourceHash: 'h', at: 1 } }))
  ]);
};
const draw = (doc: ComicDoc, id: string, status = 'ready'): ComicDoc => ({
  ...doc,
  pages: doc.pages.map((p) => (p.id === id ? { ...p, render: { ...emptyRender(), status, asset: { path: `art/${id}.webp` } } as unknown as Page['render'] } : p))
});

let ids = 0;
const plan = (doc: ComicDoc, edits: StructureEdit[], opts: Partial<Parameters<typeof planStructure>[2]> = {}) => {
  ids = 0;
  return planStructure(doc, edits, { now: NOW, newId: (p) => `${p}_new_${(ids += 1)}`, ...opts });
};
const ok = (doc: ComicDoc, edits: StructureEdit[], opts: Partial<Parameters<typeof planStructure>[2]> = {}): { after: ComicDoc; plan: StructurePlan } => {
  const out = plan(doc, edits, opts);
  if (out.ok === false) throw new Error(out.reason);
  const after = applyOps(doc, out.ops);
  // Every edit has an exact Undo.
  expect(isUndoable(doc, out.ops)).toBe(true);
  const back = applyOps(after, inverseOps(doc, out.ops));
  expect({ ...back, updatedAt: 0, trash: back.trash ?? [] }).toEqual({ ...doc, updatedAt: 0, trash: doc.trash ?? [] });
  expect(sameWire({ ...back, updatedAt: 0, trash: back.trash ?? [] }, { ...doc, updatedAt: 0, trash: doc.trash ?? [] })).toBe(true);
  // Every page's rows match its pictures.
  for (const page of after.pages) if (page.panels.length) expect(layoutPanelCount(parseLayout(effectiveLayout(page, after.format)))).toBe(page.panels.length);
  return { after, plan: out };
};
const beats = (doc: ComicDoc, id: string) => doc.pages.find((p) => p.id === id)!.panels.map((p) => p.action);
const wordsOf = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.flatMap((panel) => panel.lines.map((l) => l.text))).sort();

describe('each edit does what it says', () => {
  it('swaps two panels and each place keeps its size', () => {
    const doc = bookOf();
    const { after, plan: p } = ok(doc, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }]);
    expect(beats(after, 'pg_1')).toEqual(['Beat 1.2', 'Beat 1.1', 'Beat 1.3']);
    expect(after.pages[0].panels.map((x) => x.size)).toEqual(['wide', 'medium', 'medium']);
    expect(p.note).toBe('Swapped panels 1 and 2 on page 1.');
    expect(p.ask).toBe('Swap panels 1 and 2 on page 1');
    expect(p.art).toEqual([]);
  });

  it('moves a panel within its page and to another page', () => {
    const doc = bookOf();
    expect(beats(ok(doc, [{ do: 'move_panel', page: 2, panel: 4, to: 1 }]).after, 'pg_2')).toEqual(['Beat 2.4', 'Beat 2.1', 'Beat 2.2', 'Beat 2.3']);
    const { after, plan: p } = ok(doc, [{ do: 'move_panel', page: 1, panel: 3, toPage: 2, to: 2 }]);
    expect(beats(after, 'pg_1')).toEqual(['Beat 1.1', 'Beat 1.2']);
    expect(beats(after, 'pg_2')).toEqual(['Beat 2.1', 'Beat 1.3', 'Beat 2.2', 'Beat 2.3', 'Beat 2.4']);
    // The line keeps its id, so a selection or a comment on it still points at it.
    expect(after.pages[1].panels[1].lines[0].id).toBe('l_1_3_1');
    expect(p.note).toBe('Moved panel 3 from page 1 to page 2.');
  });

  it('adds a panel beside its neighbour, with whoever its words name', () => {
    const doc = bookOf();
    const { after, plan: p } = ok(doc, [{ do: 'add_panel', page: 1, after: 1, action: 'Mia opens the hatch' }]);
    expect(beats(after, 'pg_1')).toEqual(['Beat 1.1', 'Mia opens the hatch', 'Beat 1.2', 'Beat 1.3']);
    expect(after.pages[0].panels[1].castIds).toEqual(['c_mia']);
    expect(p.from[after.pages[0].panels[1].id]).toEqual([]);
    expect(p.from.pn_1_2).toEqual(['pn_1_2']);
  });

  it('removes a panel and its words stay, or go only when asked', () => {
    const doc = bookOf();
    const kept = ok(doc, [{ do: 'remove_panel', page: 1, panel: 2, lines: 'move' }]).after;
    expect(kept.pages[0].panels[0].lines.map((l) => l.text)).toEqual(['Words 1.1.1', 'Words 1.2.1']);
    const first = ok(doc, [{ do: 'remove_panel', page: 1, panel: 1, lines: 'move' }]).after;
    expect(first.pages[0].panels[0].lines.map((l) => l.text)).toEqual(['Words 1.1.1', 'Words 1.2.1']);
    const cut = ok(doc, [{ do: 'remove_panel', page: 1, panel: 2, lines: 'delete' }]);
    expect(wordsOf(cut.after)).not.toContain('Words 1.2.1');
    expect(cut.plan.note).toBe('Removed panel 2 from page 1 and its 1 line.');
  });

  it('merges panels into one picture with every line in reading order', () => {
    const doc = bookOf();
    const { after, plan: p } = ok(doc, [{ do: 'merge_panels', page: 2, panels: [2, 3] }]);
    expect(after.pages[1].panels).toHaveLength(3);
    expect(after.pages[1].panels[1].lines.map((l) => l.text)).toEqual(['Words 2.2.1', 'Words 2.3.1']);
    expect(after.pages[1].panels[1].action).toBe('Beat 2.2. Beat 2.3.');
    expect(p.from.pn_2_2).toEqual(['pn_2_2', 'pn_2_3']);
  });

  it('splits a panel and shares its lines between the halves', () => {
    const doc = bookOf([3], { linesEach: 3 });
    const { after, plan: p } = ok(doc, [{ do: 'split_panel', page: 1, panel: 2, second: 'Mia lets go of the rope' }]);
    const [, a, b] = after.pages[0].panels;
    expect(a.lines.map((l) => l.text)).toEqual(['Words 1.2.1', 'Words 1.2.2']);
    expect(b.lines.map((l) => l.text)).toEqual(['Words 1.2.3']);
    expect(b.action).toBe('Mia lets go of the rope');
    expect(p.from[b.id]).toEqual(['pn_1_2']);
  });

  it('splits a page in two and joins two pages into one', () => {
    const doc = bookOf();
    const split = ok(doc, [{ do: 'split_page', page: 2, at: 3 }]);
    expect(split.after.pages.map((p) => p.panels.length)).toEqual([3, 2, 2, 3, 2]);
    expect(beats(split.after, split.after.pages[2].id)).toEqual(['Beat 2.3', 'Beat 2.4']);
    expect(split.plan.note).toBe('Split page 2 into pages 2 and 3, from panel 3 on.');
    const joined = ok(doc, [{ do: 'join_pages', pages: [4, 3] }]);
    expect(joined.after.pages).toHaveLength(3);
    expect(beats(joined.after, 'pg_3')).toEqual(['Beat 3.1', 'Beat 3.2', 'Beat 3.3', 'Beat 4.1', 'Beat 4.2']);
    // The old page is in Trash whole, so it can still be brought back.
    expect(joined.after.trash?.[0].page.panels).toHaveLength(2);
  });

  it('gives a panel a whole page, or folds the page into it', () => {
    const doc = bookOf();
    const middle = ok(doc, [{ do: 'make_splash', page: 2, panel: 2, rest: 'new_page' }]);
    expect(middle.after.pages.map((p) => p.panels.map((x) => x.action))).toEqual([
      ['Beat 1.1', 'Beat 1.2', 'Beat 1.3'],
      ['Beat 2.1'],
      ['Beat 2.2'],
      ['Beat 2.3', 'Beat 2.4'],
      ['Beat 3.1', 'Beat 3.2', 'Beat 3.3'],
      ['Beat 4.1', 'Beat 4.2']
    ]);
    expect(middle.after.pages[2].panels[0].size).toBe('splash');
    const one = ok(doc, [{ do: 'make_splash', page: 2, panel: 3, rest: 'merge' }]).after.pages[1];
    expect(one.panels).toHaveLength(1);
    expect(one.panels[0].id).toBe('pn_2_3');
    expect(one.panels[0].lines.map((l) => l.text)).toEqual(['Words 2.1.1', 'Words 2.2.1', 'Words 2.3.1', 'Words 2.4.1']);
    expect(one.panels[0].size).toBe('splash');
  });

  it('adds a full-page picture between two pages without touching either', () => {
    const doc = draw(draw(bookOf(), 'pg_2'), 'pg_3');
    const { after, plan: p } = ok(doc, [{ do: 'insert_splash', after: 2, action: 'The whole harbor at dawn' }]);
    expect(after.pages.map((x) => x.id.startsWith('pg_new'))).toEqual([false, false, true, false, false]);
    expect(after.pages[2].panels[0]).toMatchObject({ size: 'splash', action: 'The whole harbor at dawn' });
    expect(p.art).toEqual([]);
    expect(p.after).toEqual([after.pages[2].id]);
  });
});

describe('several edits read the numbers the person sees', () => {
  it('a later edit still means the page it named before the earlier ones', () => {
    const doc = bookOf();
    const { after } = ok(doc, [
      { do: 'split_page', page: 1, at: 2 },
      { do: 'swap_panels', page: 3, a: 1, b: 3 }
    ]);
    expect(beats(after, 'pg_3')).toEqual(['Beat 3.3', 'Beat 3.2', 'Beat 3.1']);
  });
});

describe('no words are lost', () => {
  const edits: StructureEdit[] = [
    { do: 'swap_panels', page: 2, a: 1, b: 4 },
    { do: 'move_panel', page: 1, panel: 2, toPage: 3, to: 1 },
    { do: 'move_panel', page: 5, panel: 1, toPage: 4, to: 1 },
    { do: 'merge_panels', page: 2, panels: [1, 2, 3] },
    { do: 'split_panel', page: 2, panel: 2, second: 'Again' },
    { do: 'split_page', page: 2, at: 2 },
    { do: 'join_pages', pages: [3, 4] },
    { do: 'make_splash', page: 2, panel: 2, rest: 'new_page' },
    { do: 'make_splash', page: 2, panel: 2, rest: 'merge' },
    { do: 'remove_panel', page: 1, panel: 3, lines: 'move' }
  ];
  for (const family of [false, true]) {
    for (const edit of edits) {
      it(`${edit.do}${family ? ' in a composed book' : ''} keeps every line, translation and balloon`, () => {
        const base = bookOf([3, 4, 3, 2, 1], { translated: true, family });
        const doc = {
          ...base,
          pages: base.pages.map((p) => ({ ...p, balloons: p.panels.flatMap((panel) => panel.lines.map((l) => ({ lineId: l.id, x: 0.2, y: 0.2, w: 0.2, pinned: true }))) }))
        };
        const { after } = ok(doc, [edit], { composed: family });
        expect(wordsOf(after)).toEqual(wordsOf(doc));
        const lines = after.pages.flatMap((p) => p.panels.flatMap((panel) => panel.lines));
        for (const l of lines) expect(after.i18n!.editions.fr.lines[l.id]?.text).toBe(`FR ${l.text}`);
        for (const p of after.pages) expect(p.balloons.map((b) => b.lineId).sort()).toEqual(p.panels.flatMap((panel) => panel.lines.map((l) => l.id)).sort());
        for (const p of after.pages) for (const b of p.balloons) expect(b.x >= 0 && b.x + b.w <= 1.0001 && b.y >= 0 && b.y <= 1).toBe(true);
      });
    }
  }

  const inside = (b: { x?: number; y?: number }, box: { x: number; y: number; w: number; h: number }) =>
    b.x! >= box.x - 0.001 && b.x! <= box.x + box.w + 0.001 && b.y! >= box.y - 0.001 && b.y! <= box.y + box.h + 0.001;
  const boxesOf = (doc: ComicDoc, id: string) => {
    const page = doc.pages.find((p) => p.id === id)!;
    return new Map(panelBoxesFor(doc, page).map((box, i) => [page.panels[i].id, box]));
  };

  it('a balloon placed only in one translation goes with its panel too', () => {
    const base = bookOf([3, 4], { translated: true });
    const box = boxesOf(base, 'pg_1').get('pn_1_1')!;
    const own = { x: box.x + box.w * 0.25, y: box.y + box.h * 0.5, w: 0.2, tailX: box.x + box.w * 0.5, tailY: box.y + box.h * 0.75, pinned: true };
    // French has its balloon in panel 1 and only the height of the one in panel 2; no balloon of the original is placed.
    const second = boxesOf(base, 'pg_1').get('pn_1_2')!;
    const doc = applyOps(base, [
      { op: 'edition_balloon', lang: 'fr', lineId: 'l_1_1_1', patch: own },
      { op: 'edition_balloon', lang: 'fr', lineId: 'l_1_2_1', patch: { y: second.y + second.h * 0.5 } }
    ]);
    const { after } = ok(doc, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }]);
    const now = boxesOf(after, 'pg_1');
    const moved = after.i18n!.editions.fr.balloons;
    expect(moved.l_1_1_1).toMatchObject({ pinned: true });
    expect(moved.l_1_1_1).not.toEqual(doc.i18n!.editions.fr.balloons.l_1_1_1);
    expect(inside(moved.l_1_1_1, now.get('pn_1_1')!)).toBe(true);
    expect(inside({ x: moved.l_1_1_1.tailX, y: moved.l_1_1_1.tailY }, now.get('pn_1_1')!)).toBe(true);
    const to = now.get('pn_1_2')!;
    expect(Object.keys(moved.l_1_2_1)).toEqual(['y']);
    expect(moved.l_1_2_1.y).toBeCloseTo(to.y + to.h * 0.5, 3);
    // A page the change never touched keeps every balloon where it was.
    const elsewhere = applyOps(doc, [{ op: 'edition_balloon', lang: 'fr', lineId: 'l_2_1_1', patch: { x: 0.3, y: 0.1 } }]);
    expect(ok(elsewhere, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }]).after.i18n!.editions.fr.balloons.l_2_1_1).toEqual({ x: 0.3, y: 0.1 });
  });

  it('a balloon of a translation follows its panel to another page, and past a page that is joined', () => {
    const base = bookOf([3, 2], { translated: true });
    const box = boxesOf(base, 'pg_2').get('pn_2_2')!;
    const doc = applyOps(base, [{ op: 'edition_balloon', lang: 'fr', lineId: 'l_2_2_1', patch: { x: box.x + 0.05, y: box.y + 0.05, w: 0.2, pinned: true } }]);
    for (const edit of [{ do: 'move_panel', page: 2, panel: 2, toPage: 1, to: 1 }, { do: 'join_pages', pages: [1, 2] }] as StructureEdit[]) {
      const { after } = ok(doc, [edit]);
      const [page] = after.pages;
      const at = page.panels.findIndex((p) => p.action === 'Beat 2.2');
      expect(inside(after.i18n!.editions.fr.balloons[page.panels[at].lines[0].id], panelBoxesFor(after, page)[at]), edit.do).toBe(true);
    }
  });

  it('balloons of panels that become one picture keep their places beside each other, in every language', () => {
    const base = bookOf([3, 4], { translated: true });
    const boxes = boxesOf(base, 'pg_1');
    // Each balloon at the same spot of its own panel.
    const at = (id: string) => ({ x: Number((boxes.get(id)!.x + 0.03).toFixed(4)), y: Number((boxes.get(id)!.y + 0.03).toFixed(4)), w: 0.2, pinned: true });
    const placed = { l_1_1_1: at('pn_1_1'), l_1_2_1: at('pn_1_2'), l_1_3_1: at('pn_1_3') };
    const doc = applyOps({ ...base, pages: base.pages.map((p) => (p.id === 'pg_1' ? { ...p, balloons: Object.entries(placed).map(([lineId, b]) => ({ lineId, ...b })) } : p)) }, [
      ...Object.entries(placed).map(([lineId, b]) => ({ op: 'edition_balloon' as const, lang: 'fr', lineId, patch: b }))
    ]);
    for (const edit of [{ do: 'merge_panels', page: 1, panels: [1, 2, 3] }, { do: 'make_splash', page: 1, panel: 1, rest: 'merge' }] as StructureEdit[]) {
      const { after } = ok(doc, [edit]);
      const page = after.pages[0];
      const spots = page.panels.flatMap((p) => p.lines.map((l) => page.balloons.find((b) => b.lineId === l.id)!));
      expect(spots).toHaveLength(3);
      expect(new Set(spots.map((b) => `${b.x},${b.y}`)).size, edit.do).toBe(3);
      // The one that was above is still above.
      const was = Object.values(placed);
      was.forEach((a, i) => was.forEach((b, k) => { if (a.y < b.y) expect(spots[i].y).toBeLessThan(spots[k].y); }));
      for (const [i, l] of page.panels.flatMap((p) => p.lines).entries()) expect(after.i18n!.editions.fr.balloons[l.id]).toMatchObject({ x: spots[i].x, y: spots[i].y });
    }
  });

  it('lostWords names what is missing', () => {
    const doc = bookOf();
    const gone = { ...doc, pages: doc.pages.map((p) => (p.id === 'pg_2' ? { ...p, panels: p.panels.slice(1) } : p)) };
    expect(lostWords(doc, gone)).toEqual(['a line on page 2']);
    expect(lostWords(doc, gone, { cut: new Set(['l_2_1_1']) })).toEqual([]);
  });
});

describe('limits say why, and what would work', () => {
  it('a full page, a full panel, the page limit and an only panel', () => {
    const full = plan(bookOf([9, 3]), [{ do: 'add_panel', page: 1, after: 9, action: 'One more' }]);
    expect(full).toMatchObject({ ok: false, reason: 'Page 1 already has 9 panels, the most a page can hold. Split it into two pages first.', suggestion: { do: 'split_page', page: 1, at: 6 } });
    const words = plan(bookOf([3], { linesEach: 3 }), [{ do: 'merge_panels', page: 1, panels: [1, 2, 3] }]);
    expect(words).toMatchObject({ ok: false, suggestion: { do: 'merge_panels', page: 1, panels: [1, 2] } });
    expect((words as { reason: string }).reason).toContain('9 lines');
    expect(plan(bookOf([2, 2]), [{ do: 'split_page', page: 1, at: 2 }], { maxPages: 2 })).toMatchObject({ ok: false, reason: 'This comic already has 2 pages, the most it can hold.' });
    expect(plan(bookOf([1]), [{ do: 'remove_panel', page: 1, panel: 1, lines: 'move' }])).toMatchObject({ ok: false, reason: 'Panel 1 is the only one on page 1. Delete the page instead.' });
    expect(plan(bookOf([5, 5]), [{ do: 'join_pages', pages: [1, 2] }])).toMatchObject({ ok: false, reason: 'Together pages 1 and 2 have 10 panels, and a page holds 9. Merge or remove 1 panel first.' });
  });

  it('a page or panel that is not there, and a name that is not in the cast', () => {
    expect(plan(bookOf(), [{ do: 'swap_panels', page: 9, a: 1, b: 2 }])).toMatchObject({ ok: false, reason: 'There is no page 9. This comic has 4 pages.' });
    expect(plan(bookOf(), [{ do: 'swap_panels', page: 1, a: 1, b: 7 }])).toMatchObject({ ok: false, reason: 'Page 1 has 3 panels, so there is no panel 7.' });
    expect(plan(bookOf(), [{ do: 'add_panel', page: 1, after: 0, action: 'Hello', cast: ['Zed'] }])).toMatchObject({ ok: false });
  });

  it('a page drawing now and a handmade book stay as they are', () => {
    expect(plan(draw(bookOf(), 'pg_1', 'rendering'), [{ do: 'swap_panels', page: 1, a: 1, b: 2 }])).toMatchObject({ ok: false, reason: 'Page 1 is drawing. Ask again when it lands.' });
    expect(plan({ ...bookOf(), handmade: {} as never }, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }])).toMatchObject({ ok: false });
  });
});

describe('drawn pages and other books', () => {
  it('names every page with a drawing the change touches, and the pages to draw', () => {
    const doc = draw(bookOf(), 'pg_2');
    const split = plan(doc, [{ do: 'split_page', page: 2, at: 3 }]) as StructurePlan;
    expect(split.art).toEqual(['pg_2']);
    expect(split.draw).toEqual(split.after);
    expect(split.draw).toHaveLength(2);
    // A drawn page that would go to Trash waits for a yes too.
    const join = plan(doc, [{ do: 'join_pages', pages: [1, 2] }]) as StructurePlan;
    expect(join.art).toEqual(['pg_2']);
    expect(join.draw).toEqual(['pg_1']);
  });

  it('right-to-left and composed books: the page is laid out again and stays the comic’s own way round', () => {
    const { after } = ok(bookOf([3, 4], { rtl: true, family: true }), [{ do: 'merge_panels', page: 2, panels: [1, 2] }], { composed: true });
    expect(after.pages[1].composition?.id).toBeTruthy();
    const plain = ok(bookOf([3, 4], { rtl: true }), [{ do: 'merge_panels', page: 2, panels: [1, 2] }]).after;
    expect(plain.pages[1].composition).toBeUndefined();
    expect(plain.pages[1].layout).toBeTruthy();
  });

  it('a swap in a composed book keeps the page’s layout', () => {
    const base = bookOf([4, 4], { family: true });
    const laid = ok(base, [{ do: 'add_panel', page: 1, after: 1, action: 'New' }], { composed: true }).after;
    const { after } = ok(laid, [{ do: 'swap_panels', page: 1, a: 1, b: 5 }], { composed: true });
    expect(after.pages[0].composition?.id).toBe(laid.pages[0].composition?.id);
    expect(after.pages[0].layout).toBe(laid.pages[0].layout);
    expect(after.pages[0].panels.map((p) => p.size)).toEqual(laid.pages[0].panels.map((p) => p.size));
  });

  it('a stamp follows the words, the pictures and the drawing', () => {
    const doc = bookOf();
    const stamp = pageStamp(doc.pages[0]);
    expect(pageStamp({ ...doc.pages[0], n: 7 })).toBe(stamp);
    expect(pageStamp(draw(doc, 'pg_1').pages[0])).not.toBe(stamp);
    expect(pageStamp(applyOps(doc, [{ op: 'line', pageId: 'pg_1', panelId: 'pn_1_1', id: 'l_1_1_1', patch: { text: 'New words' } }]).pages[0])).not.toBe(stamp);
  });
});
