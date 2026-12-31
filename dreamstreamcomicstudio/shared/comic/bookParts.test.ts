import { describe, expect, it } from 'vitest';
import { authorPatch, automaticCredits, bookPartsOf, bookSequence, closingWords, creditLinesOf, makerLineOf, pageSideOf } from './book.js';
import { bookPartList, bookPartsLine } from './bookWords.js';
import { bookOf, createEmptyDoc, emptyRender, normalizeDoc, normalizeKeptPlan, pickBook, readerShowsParts, storedBookOf, type ComicDoc } from './doc.js';
import { applyOp } from './ops.js';
import { coverNeedsDraw } from './plan.js';
import { sharedTexts } from './handmade/privacy.js';
import { publishableText } from './safety.js';
import { finishingPicks } from './settle.js';
import { inverseOps } from './undo.js';

const fresh = (patch: Partial<ComicDoc['format']> = {}): ComicDoc => {
  const doc = createEmptyDoc('c1', 'The Tin Lantern', 1_700_000_000_000);
  return {
    ...doc,
    format: { ...doc.format, kind: 'comic', pageCount: 8, ...patch },
    book: pickBook({ titlePage: false, endPage: true, backCover: 'auto', pageNumbers: true, auto: ['titlePage', 'endPage', 'backCover'] })
  };
};

describe('a book that starts with all its parts', () => {
  it('works the automatic parts out from the comic each time', () => {
    expect(bookOf(fresh())).toMatchObject({ titlePage: false, endPage: true, backCover: 'auto', pageNumbers: true });
    expect(bookOf(fresh({ kind: 'storybook' }))).toMatchObject({ titlePage: true, endPage: true, backCover: 'auto' });
    expect(bookOf(fresh({ pageCount: 3 }))).toMatchObject({ endPage: false, backCover: 'none' });
    expect(bookOf(fresh({ kind: 'webtoon' }))).toMatchObject({ endPage: false, backCover: 'none' });
    expect(bookOf(fresh({ kind: 'strip' }))).toMatchObject({ endPage: false, backCover: 'none' });
  });

  it('answers with the same object for the same comic', () => {
    const doc = fresh();
    expect(bookOf(doc)).toBe(bookOf(doc));
  });

  it('a part the person switches is theirs; the others stay automatic', () => {
    const off = applyOp(fresh(), { op: 'book', patch: { endPage: false } });
    expect(off.book?.auto).toEqual(['titlePage', 'backCover']);
    expect(bookOf({ ...off, format: { ...off.format, pageCount: 20 } })).toMatchObject({ endPage: false, backCover: 'auto' });
  });

  it('another edit never freezes the automatic parts', () => {
    const doc = applyOp(fresh(), { op: 'book', patch: { premieredAt: 1_700_000_000_001, author: '  Mina   Vale ' } });
    expect(doc.book).toMatchObject({ auto: ['titlePage', 'endPage', 'backCover'], author: 'Mina Vale' });
    expect(bookOf({ ...doc, format: { ...doc.format, pageCount: 2 } }).endPage).toBe(false);
  });

  it('Undo puts the part back on automatic', () => {
    const before = fresh();
    const op = { op: 'book' as const, patch: { endPage: false } };
    const after = applyOp(before, op);
    const back = (inverseOps(before, [op]) ?? []).reduce(applyOp, after);
    expect(back.book).toEqual(before.book);
  });

  it('keeps the new fields on a reload, and an older comic stays exactly as it was', () => {
    const doc = fresh();
    expect(normalizeDoc(JSON.parse(JSON.stringify(doc))).book).toEqual(doc.book);
    const old = normalizeDoc({ ...createEmptyDoc('c2', 'Old', 1), book: { titlePage: true, endPage: false, backCover: 'auto', firstPageRight: true, uniformTrim: true } });
    expect(Object.keys(old.book!).sort()).toEqual(['backCover', 'endPage', 'firstPageRight', 'titlePage', 'uniformTrim']);
    expect(bookOf(old)).toBe(storedBookOf(old));
    expect(readerShowsParts(old)).toBe(false);
    expect(readerShowsParts(doc)).toBe(true);
    expect(readerShowsParts({ book: pickBook({ auto: [] }) })).toBe(true);
  });
});

const withPages = (doc: ComicDoc, count: number): ComicDoc => ({
  ...doc,
  pages: Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, n: i + 1, summary: `Beat ${i + 1}`, layout: '', panels: [], balloons: [], render: emptyRender() })) as unknown as ComicDoc['pages']
});
const withCast = (doc: ComicDoc, names: string[]): ComicDoc => ({
  ...doc,
  cast: names.map((name, i) => ({ id: `c${i}`, name, tier: i ? 'support' : 'lead', look: { summary: '' }, refs: [], sheet: emptyRender() })) as unknown as ComicDoc['cast']
});
const texts = (doc: ComicDoc) => creditLinesOf(doc).map((l) => l.text);

describe('the credits of a new comic', () => {
  it('names who is in it and the month it was started; the maker only once they say so', () => {
    const doc = withCast(fresh(), ['Wren', 'Otis']);
    expect(texts(doc)).toEqual(['Starring Wren, Otis', 'November 2023']);
    const signed = applyOp(doc, { op: 'book', patch: authorPatch(doc, ' Mina  Vale ') });
    expect(signed.book?.author).toBe('Mina Vale');
    expect(texts(signed)).toEqual(['Story by Mina Vale', 'Starring Wren, Otis', 'November 2023']);
    expect(makerLineOf(creditLinesOf(signed))?.text).toBe('Story by Mina Vale');
  });

  it('the same comic always gives the same lines, whatever day it is', () => {
    const doc = withCast(fresh(), ['Wren']);
    expect(texts({ ...doc, updatedAt: 1_900_000_000_000 })).toEqual(texts(doc));
  });

  it('a big cast keeps to six names and to the line’s room', () => {
    const many = withCast(fresh(), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
    expect(texts(many)[0]).toBe('Starring A, B, C, D, E, F');
    const long = withCast(fresh(), Array.from({ length: 6 }, (_, i) => `Captain ${'Longname'.repeat(4)}${i}`));
    expect(texts(long)[0].length).toBeLessThanOrEqual(120);
    expect(texts(long)[0].endsWith(',')).toBe(false);
  });

  it('the person’s own lines win, and an empty list means none', () => {
    const own = applyOp(fresh(), { op: 'book', patch: { credits: ['Words by the whole class'] } });
    expect(texts(own)).toEqual(['Words by the whole class']);
    expect(automaticCredits(creditLinesOf(own))).toBe(false);
    expect(texts(applyOp(fresh(), { op: 'book', patch: { credits: [] } }))).toEqual([]);
  });

  it('lines written down in a published copy are still known as the software’s own', () => {
    const lines = texts(applyOp(withCast(fresh(), ['Wren']), { op: 'book', patch: { author: 'Mina Vale' } }));
    const copy = { ...fresh(), book: pickBook({ endPage: true, auto: [], credits: lines }) };
    expect(texts(copy)).toEqual(lines);
    expect(automaticCredits(creditLinesOf(copy))).toBe(true);
  });

  it('an older comic prints what it printed: nothing new, until its maker gives a name', () => {
    const old = withCast({ ...createEmptyDoc('c4', 'The Paper Boat', 1_700_000_000_000), book: { titlePage: false, endPage: true, backCover: 'none', firstPageRight: true, uniformTrim: true } }, ['Wren']);
    expect(creditLinesOf(old)).toEqual([]);
    expect(creditLinesOf({ ...old, reader: { turn: 'paper', guidedOverview: true, paperTexture: true, ambient: true, credits: 'With love' } })).toEqual([]);
    expect(texts(applyOp(old, { op: 'book', patch: { author: 'Mina Vale' } }))).toEqual(['Story by Mina Vale']);
  });

  it('the name joins credits the person wrote, once, and follows a new name', () => {
    const own = applyOp(fresh(), { op: 'book', patch: { credits: ['For everyone at the harbour'] } });
    const signed = applyOp(own, { op: 'book', patch: authorPatch(own, 'Mina Vale') });
    expect(texts(signed)).toEqual(['Story by Mina Vale', 'For everyone at the harbour']);
    const renamed = applyOp(signed, { op: 'book', patch: authorPatch(signed, 'M. Vale') });
    expect(texts(renamed)).toEqual(['Story by M. Vale', 'For everyone at the harbour']);
    const unsigned = applyOp(renamed, { op: 'book', patch: authorPatch(renamed, null) });
    expect(texts(unsigned)).toEqual(['For everyone at the harbour']);
    expect(unsigned.book).not.toHaveProperty('author');
    const named = applyOp(fresh(), { op: 'book', patch: { credits: ['A tale by Mina Vale'] } });
    expect(authorPatch(named, 'Mina Vale')).toEqual({ author: 'Mina Vale' });
  });

  it('safety and the shared-name check read the name and the cover’s name line', () => {
    const doc = applyOp(applyOp(fresh(), { op: 'book', patch: { author: 'Mina Vale' } }), { op: 'cover', patch: { byline: 'Mina Vale, May 2027' } });
    expect(publishableText(doc)).toContain('Mina Vale, May 2027');
    expect(sharedTexts(doc).filter((t) => t.text.includes('Mina Vale')).map((t) => t.place).sort()).toEqual(['byline', 'credits']);
  });
});

describe('the parts in reading order', () => {
  it('a new comic: cover, its pages, The End, back cover, with numbers on', () => {
    const doc = fresh({ pageCount: 12 });
    expect(bookPartsLine(doc)).toBe('Cover, 12 pages, The End, back cover. Page numbers on.');
    expect(bookPartsLine(withPages(doc, 12))).toBe('Cover, 12 pages, The End, back cover. Page numbers on.');
    expect(bookPartList(withPages(doc, 12)).map((p) => [p.kind, p.slots.length])).toEqual([['cover', 1], ['pages', 12], ['end', 1], ['back_cover', 1]]);
    expect(bookPartsLine(fresh({ kind: 'storybook', pageCount: 6 }))).toBe('Cover, title page, 6 pages, The End, back cover. Page numbers on.');
  });

  it('a short strip and a webtoon claim nothing they do not have', () => {
    expect(bookPartsLine(fresh({ pageCount: 1 }))).toBe('Cover, 1 page. Page numbers on.');
    expect(bookPartsLine(fresh({ kind: 'strip', pageCount: 1 }))).toBe('Cover, 1 page.');
    expect(bookPartsLine(fresh({ kind: 'webtoon' }))).toBe('Cover, 8 pages.');
  });

  it('"To be continued" and "No cover" show wherever the book is listed', () => {
    const doc = applyOp(fresh(), { op: 'book', patch: { closing: 'to_be_continued', cover: 'none', pageNumbers: false } });
    expect(closingWords(doc)).toBe('To be continued');
    expect(bookPartsLine(doc)).toBe('8 pages, To be continued, back cover. Page numbers off.');
    expect(bookPartsOf(doc).some((s) => s.kind === 'cover')).toBe(false);
    expect(bookSequence(doc).find((s) => s.kind === 'end')?.label).toBe('To be continued');
  });

  it('No cover means no drawing is asked for, and Undo wants the cover again', () => {
    const doc = fresh();
    const op = { op: 'book' as const, patch: { cover: 'none' as const } };
    const off = applyOp(doc, op);
    expect(coverNeedsDraw(doc)).toBe(true);
    expect(coverNeedsDraw(off)).toBe(false);
    const back = (inverseOps(doc, [op]) ?? []).reduce(applyOp, off);
    expect(back.book).toEqual(doc.book);
    expect(coverNeedsDraw(back)).toBe(true);
  });

  it('a drawn cover taken out of the book stays in the comic', () => {
    const doc = applyOp(fresh(), { op: 'book', patch: { cover: 'none' } });
    const drawn = { ...doc, cover: { ...doc.cover, render: { status: 'ready' as const, history: [], asset: { path: 'u/a/p/b/img/cover.png', source: 'generated' as const, at: 1 } } } };
    expect(bookSequence(drawn, { audience: 'public' }).some((s) => s.kind === 'cover')).toBe(false);
    expect(normalizeDoc(drawn).cover.render.asset?.path).toBe('u/a/p/b/img/cover.png');
  });

  it('a page keeps to the side the readers open it on: the title page counts in a new comic only', () => {
    const drawn = (doc: ComicDoc): ComicDoc => ({ ...withPages(doc, 6), cover: { ...doc.cover, render: { status: 'ready', history: [], asset: { path: 'u/a/p/b/img/cover.png', source: 'generated', at: 1 } } } });
    const story = drawn(fresh({ kind: 'storybook' }));
    const plain = drawn(fresh());
    expect(pageSideOf(plain, plain.pages[0])).toBe('right');
    expect(pageSideOf(story, story.pages[0])).toBe('left');
    const old = drawn({ ...createEmptyDoc('c5', 'Old', 1), book: { titlePage: true, endPage: true, backCover: 'none', firstPageRight: true, uniformTrim: true } });
    expect(pageSideOf(old, old.pages[0])).toBe('right');
  });

  it('"While it draws" lists what the person chose, not what every new comic has', () => {
    const doc = fresh();
    expect(finishingPicks({}, doc)).toEqual([]);
    expect(finishingPicks({}, applyOp(doc, { op: 'book', patch: { titlePage: true } }))).toEqual(['title page']);
    const old = { ...doc, book: pickBook({ endPage: true, backCover: 'auto' }) };
    expect(finishingPicks({}, old)).toEqual(['The End', 'back cover']);
  });
});

describe('the plan kept behind this one', () => {
  it('keeps words only, and drops what is not a plan', () => {
    const page = { id: 'p1', n: 1, summary: 'The lantern goes out', panels: [], render: { status: 'ready', history: [], asset: { path: 'u/c/p1.png', source: 'render', at: 1 } } };
    const kept = normalizeKeptPlan({ id: 'k1', at: 5, pages: [page], castAdded: ['a', 7] });
    expect(kept?.pages[0].render).toEqual({ status: 'none', history: [] });
    expect(kept).toMatchObject({ id: 'k1', pageCount: 1, castAdded: ['a'] });
    expect(normalizeKeptPlan({ id: 'k1', pages: [] })).toBeUndefined();
    expect(JSON.stringify(kept)).not.toContain('p1.png');
  });

  it('the op stores it and null drops it', () => {
    const doc = createEmptyDoc('c3', 'Kept', 1);
    const plan = normalizeKeptPlan({ id: 'k1', at: 5, pages: [{ id: 'p1', n: 1, panels: [] }], castAdded: [] })!;
    const withPlan = applyOp(doc, { op: 'kept_plan', plan });
    expect(withPlan.keptPlan?.id).toBe('k1');
    expect(applyOp(withPlan, { op: 'kept_plan', plan: null })).not.toHaveProperty('keptPlan');
  });
});
