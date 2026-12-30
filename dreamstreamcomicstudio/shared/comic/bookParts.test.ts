import { describe, expect, it } from 'vitest';
import { bookOf, createEmptyDoc, normalizeDoc, normalizeKeptPlan, pickBook, readerShowsParts, storedBookOf, type ComicDoc } from './doc.js';
import { applyOp } from './ops.js';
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
