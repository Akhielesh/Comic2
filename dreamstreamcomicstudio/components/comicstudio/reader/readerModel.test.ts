import { describe, expect, it } from 'vitest';
import { makeSampleDoc } from '../board/__fixtures__/sampleDoc';
import { localizeDoc } from '../../../shared/comic/i18n';
import { bookViews } from '../immersive/readerLayout';
import type { BookSettings, ComicDoc } from '../../../shared/comic/doc';
import { bookPageTotal, clampIndex, fieldLanguage, isWithheld, keyDelta, pageNAt, readerItems, swipeDelta, tapDelta, viewOfItem } from './readerModel';

const withCover = () =>
  makeSampleDoc((d) => {
    d.cover.render = { status: 'ready', history: [], asset: { path: 'u/cover.png', source: 'generated', at: 0, w: 1000, h: 1500 } };
    d.pages.forEach((p, i) => {
      if (!p.render.asset) p.render = { ...p.render, asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0 } };
    });
  });

describe('reading order', () => {
  it('is the cover, then drawn pages in page order', () => {
    expect(readerItems(makeSampleDoc()).map((i) => i.key)).toEqual(['pg_1', 'pg_5']);
    expect(readerItems(withCover()).map((i) => i.key)).toEqual(['cover', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6']);
  });

  it('Meet the cast follows the cover when switched on and someone has a sheet; it is never withheld and never a page', () => {
    const on = withCover();
    on.book = { ...(on.book || { titlePage: false, endPage: false, backCover: 'none', firstPageRight: true, uniformTrim: true }), castPage: true };
    const items = readerItems(on);
    expect(items.map((i) => i.key)).toEqual(['cover', 'cast', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6']);
    expect(items[1]).toMatchObject({ kind: 'plate', plate: 'cast', label: 'Meet the cast' });
    expect(items[1].page).toBeUndefined();
    expect(isWithheld(items[1])).toBe(false);
    const noSheets = { ...on, cast: on.cast.map((c) => ({ ...c, sheet: { status: 'none' as const, history: [] } })) };
    expect(readerItems(noSheets).some((i) => i.kind === 'plate')).toBe(false);
  });

  const parts = (book: Partial<BookSettings>, doc: ComicDoc = withCover()): ComicDoc => ({ ...doc, book: { titlePage: true, endPage: true, backCover: 'auto', firstPageRight: true, uniformTrim: true, ...book } });

  it('a new comic opens with its title page and closes with its back cover; The End stays the End card', () => {
    const items = readerItems(parts({ auto: [] }));
    expect(items.map((i) => i.key)).toEqual(['cover', 'title', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6', 'back_cover']);
    expect(items.filter((i) => i.kind === 'plate').map((i) => [i.label, i.page, isWithheld(i)])).toEqual([['Title page', undefined, false], ['Back cover', undefined, false]]);
    expect(readerItems(parts({ auto: [], titlePage: false, backCover: 'none' })).every((i) => i.kind !== 'plate')).toBe(true);
  });

  it('an older comic with the same switches on, published or handmade, grows no pages', () => {
    expect(readerItems(parts({})).map((i) => i.key)).toEqual(readerItems(withCover()).map((i) => i.key));
  });

  it('nothing drawn yet: no title page or back cover stands in for a book', () => {
    const empty = makeSampleDoc((d) => d.pages.forEach((p) => (p.render = { status: 'none', history: [] })));
    expect(readerItems(parts({ auto: [] }, empty))).toEqual([]);
  });

  it('No cover leaves a drawn cover out of the book', () => {
    expect(readerItems(parts({ auto: [], titlePage: false, cover: 'none' }))[0].key).toBe('pg_1');
  });

  it('a view with a software page first or last still says its page number', () => {
    const items = readerItems(parts({ auto: [], titlePage: false }));
    const last = items.length - 1;
    expect(pageNAt(items, [last])).toBe(6); // the back cover
    expect(pageNAt(items, [])).toBe(6); // the End card
    expect(pageNAt(items, [0])).toBe(0); // the cover
    const titled = readerItems(parts({ auto: [], cover: 'none' }));
    const spreads = bookViews(titled, 'spread', { firstPageRight: true });
    // A spread of the title page and page 1 is page 1's.
    expect(pageNAt(titled, spreads[0].items)).toBe(1);
    expect(pageNAt(titled, [0])).toBe(0);
    expect(pageNAt([], undefined)).toBe(0);
  });

  it('keeps the same page when switching modes', () => {
    const spreads = [[0], [1, 2], [3, 4], [5, 6]];
    expect(viewOfItem(spreads, 4)).toBe(2);
    expect(viewOfItem(spreads, 99)).toBe(0);
  });

  it('a page withheld by the safety check (owner preview) stays in the order as a withheld item', () => {
    const doc = makeSampleDoc((d) => {
      d.cover.render = { status: 'ready', history: [], withheld: 'safety' };
      d.pages.forEach((p, i) => {
        p.render = i === 1 ? { status: 'ready', history: [], withheld: 'safety' } : { ...p.render, asset: { path: `u/p${i + 1}.png`, source: 'generated', at: 0 } };
      });
    });
    const items = readerItems(doc);
    expect(items.map((i) => i.key)).toEqual(['cover', 'pg_1', 'pg_2', 'pg_3', 'pg_4', 'pg_5', 'pg_6']);
    const held = items.filter((i) => isWithheld(i)).map((i) => i.key);
    expect(held).toEqual(['cover', 'pg_2']);
    // Nothing to fetch, sign or preload for a withheld item.
    for (const it of items.filter((i) => i.withheld)) expect(it.asset?.path).toBe('');
    expect(items[2].label).toBe('Page 2');
  });
});

describe('navigation', () => {
  it('maps keys to steps, mirrored for right-to-left', () => {
    expect(keyDelta('ArrowRight', false)).toBe(1);
    expect(keyDelta('ArrowLeft', false)).toBe(-1);
    expect(keyDelta('ArrowRight', true)).toBe(-1);
    expect(keyDelta('ArrowLeft', true)).toBe(1);
    expect(keyDelta(' ', true)).toBe(1);
    expect(keyDelta('PageUp', false)).toBe(-1);
    expect(keyDelta('a', false)).toBe(0);
  });

  it('maps swipes to steps (left swipe = next in ltr, right swipe = next in rtl)', () => {
    expect(swipeDelta(-120, 10, false)).toBe(1);
    expect(swipeDelta(120, 10, false)).toBe(-1);
    expect(swipeDelta(120, 10, true)).toBe(1);
    expect(swipeDelta(-20, 0, false)).toBe(0);
    expect(swipeDelta(-80, 200, false)).toBe(0);
  });

  it('maps taps on the outer thirds', () => {
    expect(tapDelta(0.1, false)).toBe(-1);
    expect(tapDelta(0.9, false)).toBe(1);
    expect(tapDelta(0.1, true)).toBe(1);
    expect(tapDelta(0.5, false)).toBe(0);
  });

  it('clamps indexes', () => {
    expect(clampIndex(-3, 4)).toBe(0);
    expect(clampIndex(9, 4)).toBe(3);
    expect(clampIndex(2, 0)).toBe(0);
  });


});

describe('v5 helpers: deep links, chapters, withheld pages', () => {
  it('resolves 1-based pages (0 = cover) and falls back to the nearest drawn page, saying so', async () => {
    const { resolvePageN, itemIndexForPageN } = await import('./readerModel');
    const items = readerItems(withCover());
    expect(resolvePageN(items, 0)).toEqual({ index: 0, exact: true, shownN: 0 });
    expect(resolvePageN(items, 3)).toEqual({ index: 3, exact: true, shownN: 3 });
    expect(itemIndexForPageN(items, 3)).toBe(3);
    // Only pages 1 and 5 drawn: page 3 → page 1 (the earlier one first), page 9 → page 5.
    const sparse = readerItems(makeSampleDoc());
    expect(resolvePageN(sparse, 3)).toMatchObject({ exact: false, shownN: 1 });
    expect(resolvePageN(sparse, 9)).toMatchObject({ exact: false, shownN: 5 });
    expect(resolvePageN(sparse, 0)).toMatchObject({ exact: false, shownN: 1 });
    expect(resolvePageN([], 2)).toEqual({ index: 0, exact: false, shownN: 0 });
  });

  it('knows each item’s chapter and lists chapter starts', async () => {
    const { chapterOf, chapterStarts } = await import('./readerModel');
    const doc = withCover();
    doc.pages[1].chapterTitle = 'The Lake';
    doc.pages[3].chapterTitle = '  Home  ';
    const items = readerItems(doc);
    expect(chapterOf(items, 1)).toBeUndefined();
    expect(chapterOf(items, 2)).toEqual({ title: 'The Lake', startIndex: 2 });
    expect(chapterOf(items, 3)).toEqual({ title: 'The Lake', startIndex: 2 });
    expect(chapterOf(items, 6)).toEqual({ title: 'Home', startIndex: 4 });
    expect(chapterStarts(items)).toEqual([
      { index: 2, title: 'The Lake', n: 2 },
      { index: 4, title: 'Home', n: 4 }
    ]);
  });

  it('a blocked image is withheld (never shown or fetched by the reader)', async () => {
    const { isWithheld } = await import('./readerModel');
    const doc = withCover();
    const items = readerItems(doc);
    expect(isWithheld(items[1])).toBe(false);
    items[1] = { ...items[1], asset: { ...items[1].asset, safety: { assessed: 'X', at: 1 } } };
    expect(isWithheld(items[1])).toBe(true);
  });
});

// fx-readerchrome: "Page N of M" counts to the book, not to what is drawn so far.
describe('bookPageTotal', () => {
  it('is the book’s page count, drawn or not (six pages, two drawn → 6)', () => {
    const doc = makeSampleDoc();
    expect(readerItems(doc).filter((i) => i.kind === 'page')).toHaveLength(2);
    expect(bookPageTotal(doc)).toBe(6);
  });

  it('a snapshot that kept only its drawn pages counts to the last page number (pages 1, 2, 5 and 11 → 11)', () => {
    const doc = makeSampleDoc();
    doc.pages = [1, 2, 5, 11].map((n) => ({ ...doc.pages[0], id: `pg_${n}`, n }));
    expect(bookPageTotal(doc)).toBe(11);
  });

  it('never less than the pages there are, and 0 for an empty book', () => {
    const doc = makeSampleDoc();
    doc.pages = doc.pages.map((p) => ({ ...p, n: Number.NaN }));
    expect(bookPageTotal(doc)).toBe(6);
    expect(bookPageTotal({ pages: [] })).toBe(0);
  });
});

describe('fieldLanguage', () => {
  const edition = (title?: string): { source: ComicDoc; hi: ComicDoc } => {
    const source = makeSampleDoc();
    source.i18n = {
      editions: { hi: { lang: 'hi', lines: {}, balloons: {}, ...(title ? { cover: { title: { text: title, status: 'reviewed', sourceHash: 'x', at: 1 } } } : {}) } },
      glossary: []
    } as unknown as ComicDoc['i18n'];
    return { source, hi: localizeDoc(source, 'hi') };
  };
  it('the edition’s language when it translated the field, the source’s when it kept it', () => {
    const translated = edition('केसर चोर');
    expect(fieldLanguage(translated.source, translated.hi, (d) => d.cover.title)).toBe('hi');
    const kept = edition();
    expect(fieldLanguage(kept.source, kept.hi, (d) => d.cover.title)).toBe('en');
    expect(fieldLanguage(kept.source, kept.source, (d) => d.cover.title)).toBe('en');
  });
});
