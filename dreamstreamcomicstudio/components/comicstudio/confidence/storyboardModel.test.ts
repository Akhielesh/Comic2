// Storyboard mode (dr-storyboard): a planned page not drawn yet reads as its blueprint (wireframe + lettered lines), a
// drawn page as its art, in page order, so a half-drawn book reads straight through; Read to me reads the planned lines
// in reading order (right to left for a right-to-left book).
import { describe, expect, it } from 'vitest';
import { createEmptyDoc, type ComicDoc, type Page, type Panel } from '../../../shared/comic/doc';
import { blueprintPage, drawnLayoutBoxes, panelBoxesFor } from '../../../shared/comic/pageGeometry';
import { isWithheld, readerItems } from '../reader/readerModel';
import { narrationScript } from '../immersive/narration';
import {
  STORYBOARD_DRAWN,
  STORYBOARD_NOT_DRAWN,
  panelBeat,
  panelPrompt,
  panelRefOf,
  storyboardCounts,
  storyboardItems,
  storyboardOffered,
  storyboardViewNote,
  undrawnPlannedPages
} from './storyboardModel';

const panel = (id: string, n: number, action: string, line?: string): Panel => ({
  id,
  n,
  size: 'medium',
  shot: 'medium',
  action,
  castIds: [],
  lines: line ? [{ id: `${id}_l`, kind: 'speech', speakerId: 'c_maya', text: line }] : []
});

const page = (n: number, drawn: boolean, panels: Panel[], layout = 'Row 1: two equal panels.'): Page => ({
  id: `pg_${n}`,
  n,
  summary: `Page ${n}`,
  layout,
  panels,
  render: drawn ? { status: 'ready', history: [], asset: { path: `u/c/pg_${n}.webp`, source: 'generated', at: 1, w: 800, h: 1200 } } : { status: 'none', history: [] },
  balloons: []
});

const bookOf = (rtl = false): ComicDoc => {
  const d = createEmptyDoc('sb_book', 'Lantern Lane', 0);
  d.format = { ...d.format, kind: 'comic', readingDirection: rtl ? 'rtl' : 'ltr' };
  d.pages = [
    page(3, false, [panel('p3a', 1, 'The door creaks open.', 'Hello?'), panel('p3b', 2, 'A cat blinks.', 'Mrrp.')]),
    page(1, true, [panel('p1a', 1, 'Maya on the lane.', 'What a night.')], 'One single full-page panel.'),
    page(2, false, [panel('p2a', 1, 'Maya finds a lantern.', 'Look!'), panel('p2b', 2, '  It glows   green. ', 'Whoa.')])
  ];
  return d;
};

describe('storyboardItems', () => {
  it('reads a half-drawn book straight through: art for drawn pages, the blueprint for the rest, in page order', () => {
    const d = bookOf();
    const items = storyboardItems(d);
    expect(items.map((i) => i.key)).toEqual(['pg_1', 'pg_2', 'pg_3']);
    // The drawn page is the normal reader's own item (its art).
    expect(items[0]).toEqual(readerItems(d).find((i) => i.key === 'pg_1'));
    expect(items[0].storyboard).toBeUndefined();
    expect(items[0].asset?.path).toBe('u/c/pg_1.webp');
    // Undrawn pages: no art, the blueprint page, never withheld.
    for (const it of items.slice(1)) {
      expect(it.storyboard).toBe(true);
      expect(it.asset).toBeUndefined();
      expect(isWithheld(it)).toBe(false);
      const source = d.pages.find((p) => p.id === it.key)!;
      expect(it.page).toEqual(blueprintPage(d, source));
      expect(panelBoxesFor(d, it.page!)).toEqual(drawnLayoutBoxes(d, source));
    }
    // The normal reader is unchanged: it only ever shows drawn pages.
    expect(readerItems(d).map((i) => i.key)).toEqual(['pg_1']);
    expect(readerItems(d).some((i) => i.storyboard)).toBe(false);
  });

  it('keeps a drawn cover first and a page with no panels yet in its place', () => {
    const d = bookOf();
    d.cover = { ...d.cover, render: { status: 'ready', history: [], asset: { path: 'u/c/cover.webp', source: 'generated', at: 1 } } };
    d.pages.push(page(4, false, []));
    expect(storyboardItems(d).map((i) => [i.key, !!i.storyboard])).toEqual([
      ['cover', false],
      ['pg_1', false],
      ['pg_2', true],
      ['pg_3', true],
      ['pg_4', true]
    ]);
  });

  it('keeps the Extras (PUB-4) after the last page, where the reader has them, never before page 1', () => {
    const d = bookOf();
    d.pages = d.pages.map((p) => (p.n === 1 ? { ...p, readerNote: 'The lane was my street as a kid.' } : p));
    d.release = { v: 1, extras: { on: true, notes: true } };
    const keys = storyboardItems(d).map((i) => i.key);
    expect(keys).toEqual(['pg_1', 'pg_2', 'pg_3', 'extras_note']);
    expect(storyboardItems(d).at(-1)).toMatchObject({ kind: 'plate', plate: 'extras_note' });
  });

  it('lays a right-to-left book out right to left (the blueprint mirrors), and Read to me follows it', () => {
    const ltr = bookOf(false);
    const rtl = bookOf(true);
    const ltrBoxes = panelBoxesFor(ltr, storyboardItems(ltr)[1].page!);
    const rtlBoxes = panelBoxesFor(rtl, storyboardItems(rtl)[1].page!);
    // Page 2's two panels share a row: panel 1 is on the left in a left-to-right book, on the right in a manga.
    expect(ltrBoxes[0].x).toBeLessThan(ltrBoxes[1].x);
    expect(rtlBoxes[0].x).toBeGreaterThan(rtlBoxes[1].x);
    // Read to me reads every page's scripted lines in reading order, planned pages included.
    const spoken = (d: ComicDoc) => narrationScript(d, storyboardItems(d)).map((l) => l.text);
    expect(spoken(ltr)).toEqual(['What a night.', 'Look!', 'Whoa.', 'Hello?', 'Mrrp.']);
    expect(spoken(rtl)).toEqual(['What a night.', 'Look!', 'Whoa.', 'Hello?', 'Mrrp.']);
    // The lines carry the panel they are in, so the camera and the ink ring find them on the wireframe.
    const line = narrationScript(rtl, storyboardItems(rtl)).find((l) => l.text === 'Whoa.')!;
    expect(line).toMatchObject({ itemIndex: 1, pageId: 'pg_2', panelIndex: 1 });
  });
});

describe('storyboardOffered / counts / notes', () => {
  it('is offered while a planned page is not drawn, never for an empty or fully drawn book', () => {
    const d = bookOf();
    expect(storyboardOffered(d)).toBe(true);
    expect(undrawnPlannedPages(d).map((p) => p.n)).toEqual([2, 3]);
    expect(storyboardCounts(d)).toEqual({ pages: 3, drawn: 1, undrawn: 2 });
    expect(storyboardOffered(null)).toBe(false);
    expect(storyboardOffered(createEmptyDoc('empty'))).toBe(false);
    const drawn = { ...d, pages: d.pages.map((p) => page(p.n, true, p.panels)) };
    expect(storyboardOffered(drawn)).toBe(false);
    // A page with no panels yet is nothing to read.
    expect(storyboardOffered({ pages: [page(1, false, [])] })).toBe(false);
  });

  it('notes a view with a planned page as not drawn yet', () => {
    const items = storyboardItems(bookOf());
    expect(storyboardViewNote(items, [0])).toBe(STORYBOARD_DRAWN);
    expect(storyboardViewNote(items, [0, 1])).toBe(STORYBOARD_NOT_DRAWN);
    expect(storyboardViewNote(items, [])).toBe(STORYBOARD_DRAWN);
    expect(STORYBOARD_NOT_DRAWN).toBe('Storyboard: not drawn yet');
  });

  it('names a panel for the composer and folds its beat to one line', () => {
    const d = bookOf();
    const p3 = d.pages.find((p) => p.n === 3)!;
    const ref = panelRefOf(p3, 1);
    expect(ref).toEqual({ pageId: 'pg_3', pageN: 3, panelIndex: 1, panelN: 2 });
    expect(panelPrompt(ref)).toBe('Page 3, panel 2: ');
    expect(panelBeat(d.pages.find((p) => p.n === 2)!.panels[1])).toBe('It glows green.');
    expect(panelBeat({ action: '   ' })).toBe('No beat written yet');
  });
});

describe('the plan of a new comic is a whole book', () => {
  it('opens with its title page and closes with its back cover, drawn or not', () => {
    const doc: ComicDoc = { ...bookOf(), book: { titlePage: true, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, auto: [] } };
    const undrawn = { ...doc, pages: doc.pages.map((p) => ({ ...p, render: { status: 'none' as const, history: [] } })) };
    for (const d of [doc, undrawn]) expect(storyboardItems(d).map((i) => i.key)).toEqual(['title', 'pg_1', 'pg_2', 'pg_3', 'back_cover']);
    const { auto: _new, ...older } = doc.book!;
    expect(storyboardItems({ ...doc, book: older }).map((i) => i.key)).toEqual(['pg_1', 'pg_2', 'pg_3']);
  });
});
