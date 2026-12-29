// The stored cards (card.ts), the versions of a page (layouts.ts) and "undo that" (undoLast.ts). Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, normalizeDoc, type ComicDoc, type Msg, type Page, type Panel } from '../doc';
import { applyOps, type DocOp } from '../ops';
import { inverseOps } from '../undo';
import { normalizePlacedEdit, normalizeStructureCard, normalizeVariationsCard, STRUCTURE_CARD_LIMITS } from './card';
import { planPlaced, planStructure, type PlacedEdit } from './edit';
import { fitEdits, layoutTakes, picturesAsked, rowShape } from './layouts';
import { stampsHold } from './stamp';
import { undoLast, undoLastReply, UNDO_SAYING_RE } from './undoLast';
import { plainView, structureCard } from './views';

const book = (counts: number[]): ComicDoc => {
  const doc = createEmptyDoc('doc_cards', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageCount: counts.length, pageAspect: '2:3' };
  doc.pages = counts.map(
    (c, i) =>
      ({
        id: `pg_${i + 1}`,
        n: i + 1,
        summary: '',
        layout: '',
        render: emptyRender(),
        balloons: [],
        panels: Array.from({ length: c }, (_, k): Panel => ({ id: `pn_${i + 1}_${k + 1}`, n: k + 1, size: 'medium', shot: 'medium', action: `Beat ${i + 1}.${k + 1}`, castIds: [], lines: [{ id: `l_${i + 1}_${k + 1}`, kind: 'speech', text: `Words ${i + 1}.${k + 1}` }] }))
      }) as unknown as Page
  );
  return doc;
};
let n = 0;
const opts = () => ({ now: 1, newId: (p: string) => `${p}_t${(n += 1)}` });
const words = (doc: ComicDoc) => doc.pages.flatMap((p) => p.panels.flatMap((x) => x.lines.map((l) => l.text))).sort();

describe('the stored cards', () => {
  const doc = book([3, 4]);
  const plan = planStructure(doc, [{ do: 'swap_panels', page: 1, a: 1, b: 2 }], opts());
  if (plan.ok === false) throw new Error(plan.reason);

  it('a change survives being stored, and its numbers are the old ones', () => {
    for (const state of ['done', 'staged'] as const) {
      const card = structureCard('card_1', doc, plan, state);
      expect(normalizeStructureCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
      expect(card.after[0].pictures.map((p) => p.tag)).toEqual(['2', '1', '3']);
      expect(card.after[0].pictures.map((p) => p.mark)).toEqual(['moved', 'moved', undefined]);
    }
    const staged = structureCard('card_1', doc, plan, 'staged');
    expect(stampsHold(doc, staged.stamps)).toBe(true);
    expect(stampsHold(applyOps(doc, plan.ops), staged.stamps)).toBe(false);
  });

  it('a proposal that can’t be read whole is dropped, never cut short', () => {
    const card = structureCard('card_1', doc, plan, 'staged');
    expect(normalizeStructureCard({ ...card, edits: [...card.edits!, { do: 'something_new', pageId: 'pg_1' }] })).toBeUndefined();
    expect(normalizeStructureCard({ ...card, edits: Array(STRUCTURE_CARD_LIMITS.edits + 1).fill(card.edits![0]) })).toBeUndefined();
    expect(normalizeStructureCard({ ...card, edits: [] })).toBeUndefined();
    expect(normalizePlacedEdit({ do: 'swap_panels', pageId: 'pg_1', a: '<script>', b: 'x' })).toBeNull();
  });

  it('a comic keeps a good card and drops a broken one', () => {
    const card = structureCard('card_1', doc, plan, 'done');
    const msg = { id: 'm_1', role: 'assistant', text: 'Done.', at: 1, cards: [card, { type: 'variations', id: 'x' }] } as unknown as Msg;
    expect(normalizeDoc({ ...doc, conversation: [msg] }).conversation[0].cards).toEqual([card]);
  });
});

describe('versions of a page', () => {
  it('are different shapes, the same every time, and each one works', () => {
    for (const count of [2, 3, 4, 5, 6, 8]) {
      const doc = book([count, 3]);
      const takes = layoutTakes(doc, doc.pages[0], 3, opts());
      expect(takes.length, `${count} panels`).toBeGreaterThanOrEqual(count === 2 ? 1 : 2);
      const shapes = [plainView(doc, doc.pages[0]), ...takes.map((t) => t.view)].map(rowShape);
      expect(new Set(shapes).size, `${count} panels`).toBe(shapes.length);
      expect(layoutTakes(doc, doc.pages[0], 3, opts()).map((t) => t.id)).toEqual(takes.map((t) => t.id));
      for (const t of takes) {
        const plan = planPlaced(doc, t.edits, opts());
        expect(plan.ok).toBe(true);
        if (plan.ok) expect(rowShape(plainView(applyOps(doc, plan.ops), applyOps(doc, plan.ops).pages[0]))).toBe(rowShape(t.view));
      }
      const card = { type: 'variations' as const, id: 'card_v', pageId: 'pg_1', n: 1, before: plainView(doc, doc.pages[0]), takes };
      expect(normalizeVariationsCard(JSON.parse(JSON.stringify(card)))).toEqual(card);
    }
  });

  it('fewer pictures merge the lightest neighbours and keep every word', () => {
    const doc = book([5, 3]);
    for (const count of [4, 3, 2, 1]) {
      const edits = fitEdits(doc, doc.pages[0], count, opts()) as PlacedEdit[];
      const plan = planPlaced(doc, edits, opts());
      if (plan.ok === false) throw new Error(plan.reason);
      const after = applyOps(doc, plan.ops);
      expect(after.pages[0].panels, `${count}`).toHaveLength(count);
      expect(words(after)).toEqual(words(doc));
    }
    expect(fitEdits(doc, doc.pages[0], 5, opts())).toEqual([]);
    expect(fitEdits(doc, doc.pages[0], 6, opts())).toBeNull();
  });

  it('reads how many pictures the words ask for', () => {
    expect(picturesAsked('make page 1 one big picture')).toBe(1);
    expect(picturesAsked('turn it into a splash page')).toBe(1);
    expect(picturesAsked('do page 2 in three panels')).toBe(3);
    expect(picturesAsked('give page 3 2 panels')).toBe(2);
    expect(picturesAsked('make panel 2 darker')).toBeUndefined();
    expect(picturesAsked('make page 3 calmer')).toBeUndefined();
  });
});

describe('undo that', () => {
  const doc = book([3, 3]);
  const item = (id: string, ops: DocOp[], on: ComicDoc) => ({ id, kind: 'page', target: id, label: `Changed ${id}.`, undoable: true, undo: inverseOps(on, ops), check: ops });
  const change = (pageId: string, action: string): DocOp[] => [{ op: 'panel', pageId, id: pageId.replace('pg', 'pn') + '_1', patch: { action } }];
  const a = change('pg_1', 'New one.');
  const b = change('pg_2', 'New two.');
  const live = (): ComicDoc => {
    const after = applyOps(applyOps(doc, a), b);
    return { ...after, conversation: [{ id: 'm_1', role: 'assistant', text: '', at: 1, receipt: { items: [item('Page 1', a, doc), item('Page 2', b, doc)] } }] as unknown as Msg[] };
  };

  it('takes back everything of the last reply, and then there is nothing left', () => {
    const now = live();
    const u = undoLast(now);
    expect(u.status).toBe('ready');
    const back = applyOps(now, u.ops);
    expect(back.pages.map((p) => p.panels[0].action)).toEqual(['Beat 1.1', 'Beat 2.1']);
    expect(undoLast(back).status).toBe('nothing');
    expect(undoLastReply(undoLast(back))).toContain('nothing of mine left to undo');
  });

  it('leaves what the person changed since, and asks about the rest', () => {
    const now = applyOps(live(), [{ op: 'panel', pageId: 'pg_2', id: 'pn_2_1', patch: { action: 'Mine.' } }]);
    const u = undoLast(now);
    expect(u).toMatchObject({ status: 'part', kept: ['Page 2'] });
    expect(undoLastReply(u)).toContain('You changed page 2 after that, so I can only undo the rest');
    expect(applyOps(now, u.ops).pages.map((p) => p.panels[0].action)).toEqual(['Beat 1.1', 'Mine.']);
  });

  it('hears undo as the whole message only', () => {
    for (const say of ['undo', 'Undo that.', 'go back', 'take that back', 'please undo the last change', 'revert that', 'change it back']) expect(UNDO_SAYING_RE.test(say), say).toBe(true);
    for (const say of ['undo the swap on page 2', 'go back to page 1', 'she goes back home', 'take back control']) expect(UNDO_SAYING_RE.test(say), say).toBe(false);
  });
});

describe('a page that lost or joined panels', () => {
  const shapeAfter = (count: number, edit: Parameters<typeof planStructure>[1][number]): string => {
    const doc = book([count, 3]);
    const plan = planStructure(doc, [edit], opts());
    if (plan.ok === false) throw new Error(plan.reason);
    const after = applyOps(doc, plan.ops);
    return rowShape(plainView(after, after.pages[0]));
  };

  it('keeps the other pictures where they were: a joined picture takes the room its parts had', () => {
    // Two by two: the top two become one wide picture on top, the bottom two one wide picture below.
    expect(shapeAfter(4, { do: 'merge_panels', page: 1, panels: [1, 2] })).toBe('1:4|2:4');
    expect(shapeAfter(4, { do: 'merge_panels', page: 1, panels: [3, 4] })).toBe('2:4|1:4');
    // Two, two, two: only the last row changes.
    expect(shapeAfter(6, { do: 'merge_panels', page: 1, panels: [5, 6] })).toBe('2:2|2:2|1:2');
  });
});
