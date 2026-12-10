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
  compositionById,
  compositionOf,
  draftLayoutOf,
  entryByWords,
  familyAllowed,
  familyChangeOps,
  familyFromWords,
  isLayoutQuestion,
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

  it('a page drawing now keeps its layout until the drawing is done, and says so', () => {
    const doc = bookOf();
    for (const status of ['queued', 'rendering'] as const) {
      const page = { ...doc.pages[0], render: { ...emptyRender(), status } } as Page;
      expect(layoutLockOf(page)).toBe('drawing');
      const busy: ComicDoc = { ...doc, pages: doc.pages.map((p, i) => (i === 0 ? page : p)) };
      expect(rechoosePages(busy, ['pg_1'], { shuffle: true })).toEqual([]);
      // A family change lays out every other page and leaves this one exactly as it is.
      const { ops, choices } = familyChangeOps(busy, 'cinematic', 'bold');
      expect(choices.map((c) => c.pageId)).not.toContain('pg_1');
      expect(applyOps(busy, ops).pages[0]).toEqual(page);
      expect(keptPages(busy).drawing).toBe(1);
    }
    expect(layoutLockWords('drawing', 2)).toBe('Page 2 is drawing now, so its layout waits. Ask again when the drawing is done.');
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
    expect(keptPages(doc)).toEqual({ drawn: 1, chosen: 1, frames: 0, drawing: 0 });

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

  it('a page laid out by hand keeps its layout through a family change until the person opens it again', () => {
    const doc = bookOf();
    // The generic page op rewrote page 2's sentence; its Director composition is still on the page.
    const hand: Page = { ...doc.pages[1], layout: 'One tall panel on the left, two stacked on the right, by hand.' };
    const edited: ComicDoc = { ...doc, pages: doc.pages.map((p, i) => (i === 1 ? hand : p)) };
    expect(keptPages(edited)).toEqual({ drawn: 0, chosen: 1, frames: 0, drawing: 0 });
    const { ops, choices } = familyChangeOps(edited, 'cinematic', 'bold');
    expect(choices.map((c) => c.pageId)).not.toContain('pg_2');
    expect(applyOps(edited, ops).pages[1]).toEqual(hand);
    // Shuffle from the person opens it again: the page gets a layout from the catalog.
    const [again] = rechoosePages(edited, ['pg_2'], { shuffle: true });
    expect(again?.pageId).toBe('pg_2');
  });

  it('kids keep the calm families, and a kids strip or webtoon keeps its own', () => {
    expect(familyAllowed('picturebook', true)).toBe(true);
    expect(familyAllowed('quiet', true)).toBe(true);
    expect(familyAllowed('classic', true)).toBe(true);
    expect(familyAllowed('action', true)).toBe(false);
    expect(familyAllowed('action', false)).toBe(true);
    expect(familyAllowed('strip', true)).toBe(false);
    expect(familyAllowed('strip', true, 'strip')).toBe(true);
    expect(familyAllowed('webtoon', true, 'webtoon')).toBe(true);
    expect(familyAllowed('webtoon', true, 'strip')).toBe(false);
  });

  it('a layout that is not for the book’s kind or page shape is never picked or solved', () => {
    const doc = bookOf();
    const webtoon: ComicDoc = { ...doc, format: { ...doc.format, kind: 'webtoon' } };
    const notStacked = candidatesFor(doc, 3, {}).map((c) => c.entry).find((e) => !e.kinds.includes('webtoon'));
    if (notStacked) {
      expect(pickComposition(webtoon, webtoon.pages[0], notStacked)).toBeNull();
      expect(applyOps(webtoon, [{ op: 'page_composition', pageId: 'pg_1', composition: { id: notStacked.id, v: 1, by: 'person' } }]).pages).toEqual(webtoon.pages);
    }
  });
});

/** One undrawn two-panel page on a book that can draw cells (lettering over the art), laid out as `id`. */
const cellsBookWith = (id: string): ComicDoc => {
  const doc = createEmptyDoc('doc_change_cells', 'Harbor Lights', 1);
  doc.format = { ...doc.format, pageAspect: '2:3', lettering: 'overlay', layoutFamily: 'cinematic', layoutVariety: 'bold' };
  doc.pages = [{ id: 'pg_1', n: 1, summary: 'Page 1.', layout: '', panels: panelsOf(1, 2), render: emptyRender(), balloons: [] } as unknown as Page];
  return applyOps(doc, [pickComposition(doc, doc.pages[0], compositionById(id)!, undefined, true)!]);
};

describe('the card’s Undo on a cells layout (LAY-2)', () => {
  const framesOf = (doc: ComicDoc) => doc.pages[0].panels.map((p) => p.frame?.box ?? null);

  it('a pick of another cells layout in chat, then Undo on the card, gives back exactly the earlier frames and shapes', () => {
    const before = cellsBookWith('round-window');
    expect(framesOf(before).every(Boolean)).toBe(true);
    expect(before.pages[0].composition?.shapes).toBeTruthy();
    const after = applyOps(before, [pickComposition(before, before.pages[0], compositionById('slant-pair')!, undefined, true)!]);
    expect(framesOf(after)).not.toEqual(framesOf(before));
    const card = layoutChangeCardFor('lc_cells', before, after, ['pg_1'])!;
    expect(card.changes[0].before.frames).toEqual(framesOf(before));
    expect(card.changes[0].after.frames).toEqual(framesOf(after));
    expect(layoutChangeIsCurrent(after, card)).toBe(true);
    const undone = applyOps(after, undoLayoutChange(card));
    expect(undone.pages[0]).toEqual(before.pages[0]);
    expect(layoutChangeIsCurrent(undone, card)).toBe(false);
  });

  it('Undo back to a row-safe layout clears the cells plan’s frames; Undo back to a cells layout brings them back', () => {
    const row = cellsBookWith('two-tiers');
    expect(row.pages[0].panels.some((p) => !!p.frame)).toBe(false);
    const toCells = applyOps(row, [pickComposition(row, row.pages[0], compositionById('slant-pair')!, undefined, true)!]);
    const card = layoutChangeCardFor('lc_row', row, toCells, ['pg_1'])!;
    expect(card.changes[0].before.frames).toBeUndefined();
    const back = applyOps(toCells, undoLayoutChange(card));
    expect(back.pages[0]).toEqual(row.pages[0]);
    expect(back.pages[0].panels.some((p) => !!p.frame)).toBe(false);

    const cells = cellsBookWith('slant-pair');
    const toRow = applyOps(cells, [pickComposition(cells, cells.pages[0], compositionById('two-tiers')!, undefined, true)!]);
    expect(toRow.pages[0].panels.some((p) => !!p.frame)).toBe(false);
    const again = applyOps(toRow, undoLayoutChange(layoutChangeCardFor('lc_cells_row', cells, toRow, ['pg_1'])!));
    expect(again.pages[0]).toEqual(cells.pages[0]);
  });

  it('a page with no frames snapshots exactly as before (no frames key)', () => {
    const doc = bookOf();
    const other = candidatesFor(doc, 3, {}).map((c) => c.entry).find((e) => e.id !== doc.pages[0].composition?.id)!;
    const after = applyOps(doc, [pickComposition(doc, doc.pages[0], other)!]);
    const card = layoutChangeCardFor('lc_plain', doc, after, ['pg_1'])!;
    expect('frames' in card.changes[0].before).toBe(false);
    expect('frames' in card.changes[0].after).toBe(false);
    expect(undoLayoutChange(card)[0]).not.toHaveProperty('restore.frames');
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
      'a different panel arrangement',
      'rearrange the panels on page 2',
      'make page 3 more dramatic',
      'Make page 1 more dramatic',
      'make page 3 feel bigger',
      'page 4 should feel calmer',
      'can page 2 be less busy?'
    ])
      expect(isLayoutTurn(say), say).toBe(true);
    for (const say of [
      'make the caption bigger',
      'write a funnier ending',
      'outline the story',
      'the layer is wrong',
      // Story words that are layout words only beside pages or panels.
      'Which flower arrangement should Nia bring?',
      'Should the fish splash out of the water or glide?',
      'Should I rearrange the scenes so the storm comes first?',
      'Should the robot shuffle or march?',
      'Which song composition does the band play?',
      // A scene's feel is a story or art ask, not one page's layout.
      "Let's make the fight scene more dramatic",
      'make the dialogue on page 3. More dramatic music please',
      '',
      undefined
    ])
      expect(isLayoutTurn(say), String(say)).toBe(false);
  });

  it('a question about layouts names pages, panels or a layout (ask_user refuses only those)', () => {
    for (const q of ['Which layout should page 2 use?', 'One big panel or three rows for page 4?', 'Should page 3 be a splash page?']) expect(isLayoutQuestion(q), q).toBe(true);
    for (const q of ['Which flower arrangement should Nia bring?', 'Should the fish splash out of the water?', 'How should Mara lay out the garden party?']) expect(isLayoutQuestion(q), q).toBe(false);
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
