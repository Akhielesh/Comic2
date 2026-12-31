// @vitest-environment node
// The book's parts in a published copy: a comic made since books start with all their parts goes out finished (its
// parts as they are in the whole book, its credits as words), an older one exactly as stored, and a young creator's name
// never leaves home. Invented comics only.
import { describe, expect, it } from 'vitest';
import { bookSequence, creditLinesOf, automaticCredits } from '../../../../shared/comic/book.js';
import { bookOf, readerShowsParts, type BookSettings, type ComicDoc } from '../../../../shared/comic/doc.js';
import { applyOps } from '../../../../shared/comic/ops.js';
import { releaseDoc } from '../../../../shared/comic/release/__fixtures__/releaseDoc.js';
import { buildSnapshot, contentFingerprint, planSnapshot, publishedBookOf } from './snapshot.js';

const KEY = 'K'.repeat(22);
const NEW_BOOK: Partial<BookSettings> = { titlePage: false, endPage: true, backCover: 'auto', pageNumbers: true, auto: ['titlePage', 'endPage', 'backCover'] };
const fresh = (pages = 6): ComicDoc => applyOps({ ...releaseDoc(pages), createdAt: 1_700_000_000_000 }, [{ op: 'book', patch: { ...NEW_BOOK, author: 'Mina Vale' } }]);
const publish = (doc: ComicDoc, over: { hideAuthor?: true; pageIds?: string[] } = {}) => {
  const base = planSnapshot(doc, { assetKey: KEY, pageIds: over.pageIds ?? doc.pages.map((p) => p.id), includeCover: true, languages: ['en'], rating: 'PG' });
  return buildSnapshot(doc, { ...base, publicationId: 'pub-1', publishedAt: 5, rev: 1, ...(over.hideAuthor ? { hideAuthor: true as const } : {}) });
};

describe('a new comic’s parts in the copy readers get', () => {
  it('are written down finished, with the credits as words and the mark kept', () => {
    const snap = publish(fresh());
    expect(snap.book).toMatchObject({ titlePage: false, endPage: true, backCover: 'auto', pageNumbers: true, auto: [], author: 'Mina Vale' });
    expect(snap.book?.credits?.[0]).toBe('Story by Mina Vale');
    expect(snap.book?.credits?.at(-1)).toBe('November 2023');
    expect(readerShowsParts(snap)).toBe(true);
    expect(automaticCredits(creditLinesOf(snap))).toBe(true);
    // The apps on people's phones read this one line.
    expect(snap.reader?.credits).toBe('Story by Mina Vale');
  });

  it('two published pages of a six-page book still close like the whole book', () => {
    const doc = fresh();
    const snap = publish(doc, { pageIds: doc.pages.slice(0, 2).map((p) => p.id) });
    expect(snap.pages).toHaveLength(2);
    expect(bookOf(snap)).toMatchObject({ endPage: true, backCover: 'auto' });
  });

  it('a book too short for The End goes out without one', () => {
    expect(bookOf(publish(fresh(2)))).toMatchObject({ endPage: false, backCover: 'none' });
  });

  it('No cover keeps a drawn cover out of the copy, and the change counts as one since publishing', () => {
    const doc = fresh();
    const none = applyOps(doc, [{ op: 'book', patch: { cover: 'none' } }]);
    const snap = publish(none);
    expect(publish(doc).cover.render.asset?.path).toMatch(/^pub\//);
    expect(snap.cover.render.asset).toBeUndefined();
    expect(bookSequence(snap, { audience: 'public' }).some((s) => s.kind === 'cover')).toBe(false);
    expect(contentFingerprint(none, ['en'])).not.toBe(contentFingerprint(doc, ['en']));
  });

  it('the person’s own credits stay theirs, and the phone line is not made up from them', () => {
    const snap = publish(applyOps(fresh(), [{ op: 'book', patch: { credits: ['Drawn on a rainy week'] } }]));
    expect(snap.book?.credits).toEqual(['Drawn on a rainy week']);
    expect(snap.reader?.credits).toBeUndefined();
  });

  it('what the book does not print does not travel: The End taken out takes the credits with it, and the name unless a title page prints it', () => {
    const off = applyOps(fresh(), [{ op: 'book', patch: { endPage: false, auto: ['backCover'], credits: ['For my sister'] } }]);
    const snap = publish(off);
    expect(JSON.stringify(snap)).not.toContain('For my sister');
    expect(snap.book?.author).toBeUndefined();
    expect(snap.reader?.credits).toBeUndefined();
    expect(publish(applyOps(off, [{ op: 'book', patch: { titlePage: true } }])).book?.author).toBe('Mina Vale');
  });

  it('nothing changes by itself: the same comic gives the same mark later', () => {
    const doc = fresh();
    expect(contentFingerprint({ ...doc, updatedAt: 1_999_999_999_999 }, ['en'])).toBe(contentFingerprint(doc, ['en']));
  });
});

describe('an older comic', () => {
  it('goes out exactly as stored, and reads as unchanged since publishing', () => {
    const doc = releaseDoc(3);
    expect(publishedBookOf(doc)).toBe(doc.book);
    const book = { titlePage: true, endPage: true, backCover: 'auto' as const, firstPageRight: true, uniformTrim: true, credits: ['Story: Maya'], premieredAt: 9 };
    const { premieredAt: _p, ...out } = book;
    expect(publishedBookOf({ ...doc, book })).toEqual(out);
    expect(publish({ ...doc, book }).reader?.credits).toBeUndefined();
    expect(contentFingerprint({ ...doc, book }, ['en'])).toBe(contentFingerprint({ ...doc, book: out }, ['en']));
  });
});

describe('a young creator’s name', () => {
  it('stays out of the copy wherever it was printed: the book, the credits, the reader’s line and the cover', () => {
    const doc = applyOps(fresh(), [
      { op: 'book', patch: { credits: ['Story by Mina Vale', 'Thank you to mina vale’s class', 'Drawn on a rainy week'] } },
      { op: 'cover', patch: { byline: 'Mina Vale, May 2027' } },
      { op: 'reader', patch: { credits: 'A tale by MINA VALE' } }
    ]);
    const open = JSON.stringify(publish(doc)).toLowerCase();
    expect(open).toContain('mina vale');
    const snap = publish(doc, { hideAuthor: true });
    expect(JSON.stringify(snap).toLowerCase()).not.toContain('mina vale');
    expect(snap.book?.credits).toEqual(['Drawn on a rainy week']);
    expect(snap.book).toMatchObject({ endPage: true, auto: [] });
    expect(snap.cover.byline).toBeUndefined();
  });

  it('stays out of the automatic credits too, which keep the cast and the month', () => {
    const snap = publish(fresh(), { hideAuthor: true });
    expect(JSON.stringify(snap)).not.toContain('Mina Vale');
    expect(snap.book?.credits?.at(-1)).toBe('November 2023');
    expect(snap.reader?.credits).toBeUndefined();
  });
});
