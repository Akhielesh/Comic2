// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { assetFromDisk, makePdf, paragraph, type MadePdf } from '../../../tests/pdfMade';
import { openPdf } from '../../../services/reader/pdfEngine';
import { passageToAt } from '../../../services/reader/place';
import type { FindHit, ReaderPassage } from '../../../services/reader/types';
import { passageOf } from '../marks';
import { PdfBook, type PdfFacts } from './pdfBook';

const open: PdfBook[] = [];
const bookOf = async (made: MadePdf, facts: Partial<PdfFacts> = {}): Promise<PdfBook> => {
  const book = new PdfBook(await openPdf(makePdf(made), { asset: assetFromDisk }), { labels: null, size: { width: 612, height: 792 }, listed: false, scan: false, cover: true, leftwards: false, ...facts }, false);
  open.push(book);
  return book;
};
afterEach(async () => {
  for (const book of open.splice(0)) await book.close();
});
const search = async (book: PdfBook, words: string, matchCase = false): Promise<FindHit[]> => {
  const out: FindHit[] = [];
  for await (const hit of book.find(words, { signal: new AbortController().signal, matchCase })) out.push(hit);
  return out;
};

const PAGES: MadePdf['pages'] = [
  { lines: [[72, 40, 9, 'The Quiet Harbour'], ...paragraph(72, 120, ['Stone by stone the wall was built, and the under-', 'standing between the two towns grew with it.']), [300, 760, 9, '1']] },
  { lines: [[72, 40, 9, 'The Quiet Harbour'], ...paragraph(72, 120, ['Stone was dear that year. Nobody in the town', 'had expected the r\u00e9sum\u00e9 of the harbour master.']), [300, 760, 9, '2']] },
  { lines: [[72, 40, 9, 'The Quiet Harbour'], ...paragraph(72, 120, ['The last boat came in with the evening tide and', 'the bell rang twice.']), [300, 760, 9, '3']] }
];

describe('find over a whole PDF', () => {
  it('gives the hits in order, each with its page, its place and the words around it', async () => {
    const hits = await search(await bookOf({ pages: PAGES }), 'stone');
    expect(hits.map((h) => [h.label, h.match])).toEqual([['Page 1', 'Stone'], ['Page 1', 'stone'], ['Page 2', 'Stone']]);
    expect(hits[1]).toMatchObject({ before: expect.stringMatching(/Stone by $/), after: expect.stringMatching(/^ the wall was built/) });
    expect(hits[0].place).toMatchObject({ in: 'page', page: 1, down: expect.closeTo(0.14, 1) });
    expect(new Set(hits.map((h) => h.id)).size).toBe(3);
  });

  it('finds words cut by a line\'s end, and words with accents typed without them', async () => {
    const book = await bookOf({ pages: PAGES });
    expect(await search(book, 'understanding')).toHaveLength(1);
    expect(await search(book, 'resume')).toHaveLength(1);
    expect(await search(book, 'stone', true)).toHaveLength(1);
  });

  it('does not join a running head with the text under it', async () => {
    const book = await bookOf({ pages: PAGES });
    expect(await search(book, 'harbour stone')).toEqual([]);
    expect(await search(book, 'quiet harbour')).toHaveLength(3);
  });

  it('stops when told', async () => {
    const stop = new AbortController();
    const seen: string[] = [];
    for await (const hit of (await bookOf({ pages: PAGES })).find('the', { signal: stop.signal })) {
      seen.push(hit.id);
      stop.abort();
    }
    expect(seen).toHaveLength(1);
  });

  it('knows where a hit stands, and finds a passage again on the page beside', async () => {
    const book = await bookOf({ pages: PAGES });
    const [hit] = await search(book, 'the bell rang');
    expect(book.isHit(hit.place)).toBe(true);
    const [there] = await book.whereIs({ from: hit.place, text: hit.match, before: hit.before, after: hit.after, label: hit.label });
    const words = (await book.wordsOf(3))!;
    expect(there.page).toBe(3);
    expect(words.text.slice(there.span.from, there.span.to)).toBe('the bell rang');
    expect((await book.whereIs({ from: { in: 'page', page: 2 }, text: 'the bell rang twice', label: 'Page 2' }))[0].page).toBe(3);
    expect(await book.whereIs({ from: { in: 'page', page: 1 }, text: 'words that are nowhere in it', label: 'Page 1' })).toEqual([]);
  });
});

describe('a highlight that was kept', () => {
  const kept = (passage: Parameters<typeof passageToAt>[0] & { text: string }): ReaderPassage => passageOf({ id: 'h', at: passageToAt(passage), text: passage.text, hue: 3, asked: [], createdAt: 0, updatedAt: 0 })!;
  it('is on the word that was marked, though the same word stands earlier in the line', async () => {
    const book = await bookOf({ pages: [{ lines: paragraph(72, 120, ['The tenant pays the net rent, and the tenant pays', 'the tenant tax of 4.2% or, from May, of 4.2% as well.']) }] });
    const words = (await book.wordsOf(1))!;
    for (const text of ['tenant', '4.2%', 'pays', 'of'])
      for (let at = words.text.indexOf(text); at >= 0; at = words.text.indexOf(text, at + 1)) {
        const [there] = await book.whereIs(kept({ from: book.placeAt(1, words, at), nth: book.nthOf(1, words, text, at), text }));
        expect([text, there.span]).toMatchObject([text, { from: at, to: at + text.length }]);
      }
  });
  it('that runs over three pages is on all three', async () => {
    const text = 'the harbour master. The last boat came in with the evening tide and the bell rang twice. In the morning the boats';
    const book = await bookOf({ pages: [{ lines: paragraph(72, 120, ['Nobody had seen', 'the harbour master.']) }, { lines: paragraph(72, 120, ['The last boat came in with the evening tide and', 'the bell rang twice.']) }, { lines: paragraph(72, 120, ['In the morning the boats', 'were gone.']) }] });
    const words = (await book.wordsOf(1))!;
    const passage = { from: book.placeAt(1, words, words.text.indexOf('the harbour')), to: { in: 'page' as const, page: 3 }, text };
    expect((await book.whereIs(kept(passage))).map((p) => p.page)).toEqual([1, 2, 3]);
  });
});

describe('what a page brings besides its words', () => {
  it('gives the links that may be followed, and no others', async () => {
    const link = (left: number, action: string): string => `<</Type/Annot/Subtype/Link/Rect[${left} 600 ${left + 50} 620]${action}>>`;
    const book = await bookOf({
      pages: [
        { annots: [link(50, '/A<</S/URI/URI(https://example.com/a)>>'), link(110, '/A<</S/URI/URI(mailto:harbour@example.com)>>'), link(170, '/A<</S/URI/URI(javascript:alert\\(1\\))>>'), link(230, '/A<</S/JavaScript/JS(app.alert\\(1\\))>>'), link(290, '/A<</S/Launch/F(calc.exe)>>'), link(350, '/Dest[P3 /XYZ 0 396 null]')] },
        {},
        {}
      ]
    });
    const { links } = await book.extrasOf(1);
    const led = await Promise.all(links.map((l) => book.follow(l, 1)));
    expect(led.filter(Boolean)).toEqual([{ url: 'https://example.com/a' }, { url: 'mailto:harbour@example.com' }, { place: { in: 'page', page: 3, down: 0.5 } }]);
    expect(links[0].box).toMatchObject({ x: expect.closeTo(50 / 612, 3), y: expect.closeTo(172 / 792, 3) });
  });

  it('gives a comment as plain words, with who wrote it', async () => {
    const book = await bookOf({ pages: [{ annots: ['<</Type/Annot/Subtype/Text/Rect[50 600 70 620]/T(Ada)/Contents(Is this <b>right</b>?)/M(D:20240131120000Z)>>'] }] });
    const { notes } = await book.extrasOf(1);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ by: 'Ada', words: 'Is this <b>right</b>?' });
    expect(notes[0].when).toMatch(/2024/);
  });

  it('makes a link of an address that is only written there', async () => {
    const book = await bookOf({ pages: [{ lines: [[72, 100, 12, 'See https://example.com/tides (in English).']] }] });
    const words = (await book.wordsOf(1))!;
    expect(book.written(words).map(({ span, url }) => [words.text.slice(span.from, span.to), url])).toEqual([['https://example.com/tides', 'https://example.com/tides']]);
    // Brackets by the thousand after an address are left off at once.
    const text = `https://example.com/${')'.repeat(200_000)}`;
    const from = performance.now();
    expect(book.written({ ...words, text }).map(({ span }) => span.to)).toEqual(['https://example.com/'.length]);
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});

it('gives the words from a place on, for "Ask about this page" and for listening', async () => {
  const book = await bookOf({ pages: PAGES });
  expect(await book.wordsAt({ in: 'page', page: 2 })).toMatch(/^Stone was dear that year\. Nobody in the town\shad expected/);
  expect(await book.wordsAt({ in: 'page', page: 9 })).toBe('');
});
