// @vitest-environment node
// Changing how the pages are built is saved like any other edit: every kind of edit, its Undo and its "Do it again" go
// through the check a save goes through (jobs.ts sanitizePatchOps) and leave the pages exactly as planned. A new kind of
// edit has no entry here until it is added, and the type check stops until it is. Synthetic docs only.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAPS } from '../../../../shared/comic/capabilities.js';
import { COMPOSITIONS } from '../../../../shared/comic/composition/catalog.js';
import { composedLayoutsOn } from '../../../../shared/comic/composition/family.js';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel } from '../../../../shared/comic/doc.js';
import { applyOps, type DocOp } from '../../../../shared/comic/ops.js';
import { planPlaced, STRUCTURE_EDIT_KINDS, type PlacedEdit } from '../../../../shared/comic/structure/edit.js';
import { inverseOps } from '../../../../shared/comic/undo.js';
import { sanitizePatchOps } from '../jobs.js';

const panelsOf = (n: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({
    id: `pn_${n}_${k + 1}`, n: k + 1, size: k ? 'medium' : 'wide', shot: k ? 'medium' : 'wide', action: `Beat ${n}.${k + 1}`, castIds: ['c_mia'],
    lines: [1, 2].map((i) => ({ id: `l_${n}_${k + 1}_${i}`, kind: 'speech', speakerId: 'c_mia', text: `Words ${n}.${k + 1}.${i}` }))
  })) as Panel[];

/** Four pages; page 2 has balloons placed by hand. `drawn`: every page has its picture. */
const bookOf = (drawn: boolean, family: boolean): ComicDoc => {
  const doc = createEmptyDoc('doc_structure_save', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: 4, pageAspect: '2:3', ...(family ? { layoutFamily: 'classic' as const, layoutVariety: 'varied' as const } : {}) };
  doc.cast = [{ id: 'c_mia', name: 'Mia', kind: 'person', tier: 'main', look: { summary: 'red coat' }, refs: [], sheet: emptyRender() } as unknown as ComicDoc['cast'][number]];
  doc.pages = [3, 4, 2, 3].map((count, i) => ({
    id: `pg_${i + 1}`, n: i + 1, summary: `Page ${i + 1}.`, layout: '', panels: panelsOf(i + 1, count), balloons: [],
    render: drawn ? { ...emptyRender(), status: 'ready', asset: { path: `u/o/p/doc_structure_save/img/pg_${i + 1}.webp`, source: 'generated', at: 1, w: 800, h: 1200 } } : emptyRender()
  })) as unknown as Page[];
  doc.pages[1].balloons = [{ lineId: 'l_2_1_1', x: 0.2, y: 0.1, w: 0.3, pinned: true }, { lineId: 'l_2_3_1', x: 0.6, y: 0.6, w: 0.3, pinned: true }];
  return doc;
};

/** A layout for three panels that is not the one the page has now. */
const threePanels = COMPOSITIONS.filter((c) => c.rowSafe && c.panels === 3)[1].id;

/** One of every kind of edit there is (two where a kind has two ways to end). */
const EDITS: { [K in PlacedEdit['do']]: Extract<PlacedEdit, { do: K }>[] } = {
  swap_panels: [{ do: 'swap_panels', pageId: 'pg_2', a: 'pn_2_1', b: 'pn_2_3' }],
  move_panel: [
    { do: 'move_panel', pageId: 'pg_2', panelId: 'pn_2_4', toPageId: 'pg_2', to: 1 },
    { do: 'move_panel', pageId: 'pg_2', panelId: 'pn_2_4', toPageId: 'pg_3', to: 1 }
  ],
  add_panel: [{ do: 'add_panel', pageId: 'pg_2', afterId: 'pn_2_1', action: 'A gull lands on the rail.', castIds: ['c_mia'] }],
  remove_panel: [
    { do: 'remove_panel', pageId: 'pg_2', panelId: 'pn_2_2', lines: 'move' },
    { do: 'remove_panel', pageId: 'pg_2', panelId: 'pn_2_2', lines: 'delete' }
  ],
  merge_panels: [{ do: 'merge_panels', pageId: 'pg_2', panelIds: ['pn_2_1', 'pn_2_2'] }],
  split_panel: [{ do: 'split_panel', pageId: 'pg_2', panelId: 'pn_2_1', second: 'The lamp goes out.' }],
  split_page: [{ do: 'split_page', pageId: 'pg_2', panelId: 'pn_2_3' }],
  join_pages: [{ do: 'join_pages', pageId: 'pg_3', withId: 'pg_4' }],
  make_splash: [
    { do: 'make_splash', pageId: 'pg_2', panelId: 'pn_2_2', rest: 'new_page' },
    { do: 'make_splash', pageId: 'pg_2', panelId: 'pn_2_2', rest: 'merge' }
  ],
  insert_splash: [{ do: 'insert_splash', afterId: 'pg_2', action: 'The whole harbor at dawn.', castIds: ['c_mia'] }],
  set_layout: [{ do: 'set_layout', pageId: 'pg_1', layout: threePanels, by: 'person' }]
};

/** An account with page layouts on. */
const caps = { ...DEFAULT_CAPS, maxPages: 40, composedLayouts: true };
const save = (doc: ComicDoc, ops: DocOp[]): ComicDoc =>
  applyOps(doc, sanitizePatchOps(doc, JSON.parse(JSON.stringify(ops)), { userId: 'o', caps, rating: 'PG-13', now: 1_700_000_000_000 } as never));
/** The pages as the person sees them: order, sentence, layout, pictures, words and balloons. */
const book = (doc: ComicDoc) =>
  doc.pages.map((p) => ({
    id: p.id, n: p.n, summary: p.summary, layout: p.layout, composition: p.composition ?? null, art: p.render.asset?.path ?? null, balloons: p.balloons.map((b) => b.lineId),
    panels: p.panels.map((x) => ({ id: x.id, n: x.n, size: x.size, action: x.action, castIds: x.castIds, lines: x.lines.map((l) => [l.id, l.text]) }))
  }));

const cases = Object.values(EDITS)
  .flat()
  .flatMap((edit) => [true, false].flatMap((composed) => [true, false].map((drawn) => ({ edit: edit as PlacedEdit, composed, drawn }))))
  // Another layout for a page needs page layouts on.
  .filter((c) => c.composed || c.edit.do !== 'set_layout')
  .map((c) => ({ ...c, name: [c.edit.do, 'rest' in c.edit ? c.edit.rest : 'lines' in c.edit ? c.edit.lines : 'toPageId' in c.edit && c.edit.toPageId !== c.edit.pageId ? 'to another page' : '', c.composed ? 'page layouts on' : 'page layouts off', c.drawn ? 'drawn' : 'not drawn'].filter(Boolean).join(', ') }));

describe('every structure edit saves, undoes and is done again', () => {
  it('has every kind the Director can make', () => {
    expect(Object.keys(EDITS)).toEqual(expect.arrayContaining([...STRUCTURE_EDIT_KINDS]));
    expect(composedLayoutsOn(caps)).toBe(true);
  });

  it.each(cases)('$name', ({ edit, composed, drawn }) => {
    const before = bookOf(drawn, composed);
    let ids = 0;
    const plan = planPlaced(before, [edit], { composed, cells: false, kids: false, now: 1_700_000_000_000, newId: (p) => `${p}_new_${(ids += 1)}` });
    if (plan.ok === false) throw new Error(plan.reason);
    const planned = applyOps(before, plan.ops);
    expect(book(planned)).not.toEqual(book(before));
    const saved = save(before, plan.ops);
    expect(book(saved)).toEqual(book(planned));
    const undone = save(saved, inverseOps(before, plan.ops));
    expect(book(undone)).toEqual(book(before));
    expect(book(save(undone, plan.ops))).toEqual(book(planned));
  });
});
