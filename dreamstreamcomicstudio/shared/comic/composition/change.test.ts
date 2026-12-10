// One layout change, the same from a tap and from chat (LAY-1; docs/features/page-compositions.md): locks and their
// words, names, beats, the person's pick, the family change and its exact Undo, the layout hint words, and the draft's
// "Layout:" / "Page shape:" lines. Synthetic docs only.

import { describe, expect, it } from 'vitest';
import { createEmptyDoc, emptyRender, type ComicDoc, type Page, type Panel } from '../doc';
import { applyOps } from '../ops';
import {
  beatOf,
  candidatesFor,
  chooseCompositions,
  compositionOf,
  draftLayoutOf,
  entryByWords,
  familyAllowed,
  familyChangeOps,
  familyFromWords,
  isLayoutTurn,
  keptPages,
  layoutChangeCardFor,
  layoutChangeIsCurrent,
  layoutLockOf,
  layoutLockWords,
  pickComposition,
  rechoosePages,
  undoLayoutChange,
  withChoices
} from './index';

const panelsOf = (pageN: number, count: number): Panel[] =>
  Array.from({ length: count }, (_, k) => ({
    id: `pn_${pageN}_${k + 1}`,
    n: k + 1,
    size: 'medium',
    shot: k === 0 ? 'wide' : 'medium',
    action: `Beat ${k + 1}.`,
    castIds: [],
    lines: []
  })) as Panel[];

/** Four undrawn pages of three panels, laid out by the Director in the Classic family. */
const bookOf = (): ComicDoc => {
  const doc = createEmptyDoc('doc_change', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', layoutFamily: 'classic', layoutVariety: 'varied' };
  doc.pages = [1, 2, 3, 4].map((n) => ({ id: `pg_${n}`, n, summary: `Page ${n}.`, layout: '', panels: panelsOf(n, 3), render: emptyRender(), balloons: [] }) as unknown as Page);
  doc.pages = withChoices(doc.pages, chooseCompositions(doc, { family: 'classic' }));
  return doc;
};

const drawnPage = (page: Page): Page => ({ ...page, render: { ...emptyRender(), status: 'ready', asset: { path: `art/${page.id}.webp` } } as unknown as Page['render'] });

describe('locks and their words', () => {
  it('a drawn page, hand-cut frames and an empty page each say why their layout stays', () => {
    const doc = bookOf();
    expect(layoutLockOf(doc.pages[0])).toBeNull();
    expect(layoutLockOf(drawnPage(doc.pages[0]))).toBe('drawn');
    expect(layoutLockOf({ ...doc.pages[0], panels: [] })).toBe('empty');
    expect(layoutLockWords('drawn', 3)).toBe('Page 3 is drawn, so its layout stays. Open Layout on its tile to see another and redraw the page to it.');
    expect(layoutLockWords('frames', 2)).toMatch(/^Page 2's frames were placed by hand/);
    expect(layoutLockWords('empty', 4)).toBe('Page 4 has no panels yet.');
  });
});

describe('names and beats', () => {
  it('a layout by id, by name in any case, or not at all', () => {
    const doc = bookOf();
    const pool = candidatesFor(doc, 3, {}).map((c) => c.entry);
    const first = pool[0];
    expect(entryByWords(first.id, pool)?.id).toBe(first.id);
    expect(entryByWords(first.name.toUpperCase(), pool)?.id).toBe(first.id);
    expect(entryByWords('a layout nobody drew', pool)).toBeUndefined();
    expect(entryByWords(42, pool)).toBeUndefined();
  });

  it('a beat as the enum or inside words', () => {
    expect(beatOf('action')).toBe('action');
    expect(beatOf('a quiet moment')).toBe('quiet');
    expect(beatOf('  REVEAL ')).toBe('reveal');
    expect(beatOf('something else')).toBeUndefined();
    expect(beatOf(7)).toBeUndefined();
  });
});

describe('the person’s pick and its exact Undo', () => {
  it('picks a layout for one page, the card says before and after, and Undo puts the page back byte for byte', () => {
    const doc = bookOf();
    const page = doc.pages[1];
    const other = candidatesFor(doc, 3, {}).map((c) => c.entry).find((e) => e.id !== page.composition?.id)!;
    const op = pickComposition(doc, page, other)!;
    expect(op).toMatchObject({ op: 'page_composition', pageId: 'pg_2', composition: { id: other.id, by: 'person' } });
    const after = applyOps(doc, [op]);
    expect(compositionOf(after, after.pages[1])?.id).toBe(other.id);
    const card = layoutChangeCardFor('lc_1', doc, after, ['pg_2'])!;
    expect(card.changes).toHaveLength(1);
    expect(card.changes[0]).toMatchObject({ pageId: 'pg_2', n: 2 });
    expect(layoutChangeIsCurrent(after, card)).toBe(true);
    const undone = applyOps(after, undoLayoutChange(card));
    expect(undone.pages).toEqual(doc.pages);
    expect(layoutChangeIsCurrent(undone, card)).toBe(false);
  });

  it('a layout with another panel count is no pick', () => {
    const doc = bookOf();
    const four = candidatesFor(doc, 4, {})[0].entry;
    expect(pickComposition(doc, doc.pages[0], four)).toBeNull();
  });

  it('Shuffle finds another layout and never the one the page has', () => {
    const doc = bookOf();
    const now = doc.pages[2].composition!.id;
    const [choice] = rechoosePages(doc, ['pg_3'], { shuffle: true });
    expect(choice.pageId).toBe('pg_3');
    expect(choice.composition.id).not.toBe(now);
    expect(choice.composition.by).toBe('person');
    expect(rechoosePages({ ...doc, pages: doc.pages.map((p, i) => (i === 2 ? drawnPage(p) : p)) }, ['pg_3'], { shuffle: true })).toEqual([]);
  });
});

describe('a family change', () => {
  it('lays out every page the Director chose again, keeps the person’s and the drawn ones, and Undo clears a first family', () => {
    let doc = bookOf();
    const mine = candidatesFor(doc, 3, {}).map((c) => c.entry).find((e) => e.id !== doc.pages[0].composition?.id)!;
    doc = applyOps(doc, [pickComposition(doc, doc.pages[0], mine)!]);
    doc = { ...doc, pages: doc.pages.map((p) => (p.n === 4 ? drawnPage(p) : p)) };
    expect(keptPages(doc)).toEqual({ drawn: 1, chosen: 1, frames: 0 });

    const legacy: ComicDoc = { ...doc, format: { ...doc.format } };
    delete legacy.format.layoutFamily;
    delete legacy.format.layoutVariety;
    const { ops, choices } = familyChangeOps(legacy, 'cinematic', 'bold');
    expect(ops[0]).toEqual({ op: 'format', patch: { layoutFamily: 'cinematic', layoutVariety: 'bold' } });
    expect(choices.map((c) => c.pageId)).not.toContain('pg_1');
    expect(choices.map((c) => c.pageId)).not.toContain('pg_4');

    const after = applyOps(legacy, ops);
    expect(after.format).toMatchObject({ layoutFamily: 'cinematic', layoutVariety: 'bold' });
    expect(after.pages[0]).toEqual(legacy.pages[0]);
    expect(after.pages[3]).toEqual(legacy.pages[3]);
    const card = layoutChangeCardFor('lc_2', legacy, after, choices.map((c) => c.pageId), { before: undefined, after: 'cinematic', variety: 'bold' })!;
    expect(layoutChangeIsCurrent(after, card)).toBe(true);

    const undone = applyOps(after, undoLayoutChange(card));
    expect('layoutFamily' in undone.format).toBe(false);
    expect('layoutVariety' in undone.format).toBe(false);
    expect(undone.pages).toEqual(legacy.pages);
  });

  it('kids keep the calm families', () => {
    expect(familyAllowed('picturebook', true)).toBe(true);
    expect(familyAllowed('quiet', true)).toBe(true);
    expect(familyAllowed('classic', true)).toBe(true);
    expect(familyAllowed('action', true)).toBe(false);
    expect(familyAllowed('action', false)).toBe(true);
  });
});

describe('the layout hint words', () => {
  it('a turn about layouts, in the words people use', () => {
    for (const say of [
      'lay out page 3 as one big picture',
      'can you re-arrange page 2',
      'shuffle page 4',
      'a splash page for the reveal',
      'make the pages more cinematic',
      'less varied pages please',
      'change the page family',
      'a different panel arrangement'
    ])
      expect(isLayoutTurn(say), say).toBe(true);
    for (const say of ['make the caption bigger', 'write a funnier ending', 'outline the story', 'the layer is wrong', '', undefined]) expect(isLayoutTurn(say), String(say)).toBe(false);
  });
});

describe('the draft’s layout lines', () => {
  it('reads a known family by name or id and a known page shape; the last line wins; anything else is ignored', () => {
    expect(familyFromWords('Picture book')).toBe('picturebook');
    expect(familyFromWords('CINEMATIC')).toBe('cinematic');
    expect(familyFromWords('wobbly')).toBeUndefined();
    expect(draftLayoutOf('A lighthouse keeper finds a whale.\nLayout: Cinematic\nPage shape: 4:5')).toEqual({ layoutFamily: 'cinematic', pageAspect: '4:5' });
    expect(draftLayoutOf('Layout: Quiet.\nLayout: Manga')).toEqual({ layoutFamily: 'manga' });
    expect(draftLayoutOf('Layout: wobbly\nPage shape: 7:9')).toEqual({});
    expect(draftLayoutOf('The layout: of the town is odd')).toEqual({});
  });
});
