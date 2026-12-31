import { describe, expect, it } from 'vitest';
import { findIn, fold } from './pdfFind';
import { edgesOf, furnitureOf, hasWords, layoutPage, plainWords, type PageWords, type RawText } from './pdfLayout';

const [WIDE, HIGH] = [600, 800];
type Item = [words: string, x: number, down: number, more?: { size?: number; width?: number; dir?: string; font?: string; angle?: number }];
const raw = ([str, x, down, { size = 10, width, dir = 'ltr', font = 'body', angle = 0 } = {}]: Item): RawText => ({
  str,
  dir,
  width: width ?? str.length * size * 0.5,
  height: size,
  fontName: font,
  transform: [size * Math.cos(angle), size * Math.sin(angle), -size * Math.sin(angle), size * Math.cos(angle), x, HIGH - down]
});
const page = (...items: Item[]): PageWords => layoutPage({ items: items.map(raw), styles: {} }, { width: WIDE, height: HIGH, transform: [1, 0, 0, -1, 0, HIGH] });
const lines = (x: number, down: number, words: string[], width = 220): Item[] => words.map((line, i) => [line, x, down + i * 13, { width }]);

describe('the words of a page, in order', () => {
  it('joins the lines of a paragraph, and a word the end of a line cut in two', () => {
    const words = page(...lines(60, 100, ['The tide came in under-', 'neath the old stone', 'bridge.']), ...lines(60, 180, ['A new paragraph begins', 'further down.']));
    expect(plainWords(words)).toBe('The tide came in underneath the old stone bridge.\n\nA new paragraph begins further down.');
  });

  it('keeps the hyphen of a word that is written with one', () => {
    expect(plainWords(page(...lines(60, 100, ['It was a well-', 'known harbour in', 'the south.'])))).toBe('It was a well-known harbour in the south.');
    expect(plainWords(page(...lines(60, 100, ['The rent is due twenty-', 'one days after the', 'date.'])))).toBe('The rent is due twenty-one days after the date.');
  });

  it('reads one column to its end before the next', () => {
    const left = Array.from({ length: 12 }, (_, i) => `left line ${i + 1} of the text here`);
    const right = Array.from({ length: 12 }, (_, i) => `right line ${i + 1} of the text here`);
    // Drawn across, row by row, as some programs do.
    const across = left.flatMap((l, i): Item[] => [[l, 50, 200 + i * 13, { width: 230 }], [right[i], 320, 200 + i * 13, { width: 230 }]]);
    const said = plainWords(page(['A title over both of the columns', 80, 120, { size: 18, width: 420 }], ...across));
    expect(said.startsWith('A title over both of the columns')).toBe(true);
    expect(said.indexOf('left line 12')).toBeLessThan(said.indexOf('right line 1 '));
    expect(said.indexOf('left line 2 ')).toBeLessThan(said.indexOf('left line 3 '));
  });

  it('keeps a table in its rows', () => {
    const rows = [['Item', 'Jan', 'Feb', 'Total'], ['Rent', '441', '1,964', '2,405'], ['Wages', '1,934', '1,325', '3,259'], ['Travel', '2,976', '1,153', '4,129']];
    const words = page(...rows.flatMap((row, r) => row.map((cell, c): Item => [cell, 60 + c * 120, 200 + r * 18, { width: cell.length * 5 }])));
    const said = plainWords(words);
    expect(words.blocks.some((b) => b.as === 'table')).toBe(true);
    expect(said).toMatch(/Rent\s*\|\s*441\s*\|\s*1,964\s*\|\s*2,405/);
    expect(said.indexOf('Total')).toBeLessThan(said.indexOf('Rent'));
  });

  it('gives Arabic and Hebrew in the order they are spoken', () => {
    const words = page(['\u05d4\u05e0\u05de\u05dc \u05d4\u05e9\u05e7\u05d8', 300, 100, { dir: 'rtl', width: 100 }], ['\u05e9\u05dc \u05d4\u05e2\u05d9\u05e8', 220, 100, { dir: 'rtl', width: 70 }]);
    expect(words.rtl).toBe(true);
    expect(plainWords(words)).toBe('\u05d4\u05e0\u05de\u05dc \u05d4\u05e9\u05e7\u05d8 \u05e9\u05dc \u05d4\u05e2\u05d9\u05e8');
  });

  it('writes a raised or lowered figure as one, and finds it as plain figures', () => {
    const words = page(
      ['Rent of 1,250', 60, 100, { width: 65 }], ['3', 125, 96, { size: 6, width: 3 }], ['for 45 m', 132, 100, { width: 40 }], ['2', 172, 96, { size: 6, width: 3 }], ['of floor and CO', 180, 100, { width: 75 }], ['2', 255, 102, { size: 6, width: 3 }],
      ['There are 6.02 x 10', 60, 140, { width: 95 }], ['23', 155, 136, { size: 6, width: 6 }], ['of them on the 1', 165, 140, { width: 80 }], ['st', 245, 136, { size: 6, width: 5 }],
      ['3', 60, 700, { size: 5, width: 3 }], ['Before tax.', 64, 703, { size: 8, width: 40 }]
    );
    const said = plainWords(words);
    expect(said).toContain('Rent of 1,250³ for 45 m² of floor and CO₂');
    expect(said).toContain('6.02 x 10²³ of them on the 1st');
    expect(said).toContain('³ Before tax.');
    const at = findIn(fold(words.text), '6.02 x 1023')[0];
    expect(words.text.slice(at.from, at.to)).toBe('6.02 x 10²³');
    expect(words.pieces[words.pieceOf[at.to - 1]].str).toBe('23');
  });

  it('leaves small letters on the line as they are: small capitals, a first letter over three lines', () => {
    const words = page(['C', 60, 100, { width: 7 }], ['HAPTER 1', 67, 100, { size: 7, width: 30 }], ['O', 60, 160, { size: 36, width: 26 }], ...lines(88, 136, ['nce there were 2 of', 'them on the hill, and', 'nobody knew why.']));
    expect(plainWords(words)).toContain('CHAPTER 1');
    expect(plainWords(words)).toContain('were 2 of');
  });

  it('reads letters set one under the other, though some were put a little too high', () => {
    // As a browser writes vertical text with a font that has no measures for it.
    const down = [100, 96, 116, 113, 127, 125, 139, 138];
    const words = page(...[...'\u671d\u306e\u6e2f\u306f\u9759\u304b\u3067\u3059'].map((c, i): Item => [c, i % 2 ? 459 : 458.8, down[i], { size: 12, width: 12 }]));
    expect(words.turn).toBe(1);
    expect(plainWords(words)).toBe('\u671d\u306e\u6e2f\u306f\u9759\u304b\u3067\u3059');
  });

  it('knows a page that reads from the side, and sets a stamp across it apart', () => {
    const side = Array.from({ length: 6 }, (_, i): Item => [`A line that runs up the page ${i + 1}.`, 100 + i * 13, 700, { angle: Math.PI / 2, width: 240 }]);
    const words = page(...side, ['DRAFT', 300, 400, { angle: 0.8, size: 60, width: 200 }]);
    expect(words.turn).not.toBe(0);
    expect(plainWords(words)).toMatch(/^A line that runs up the page 1\.\sA line[\s\S]*page 6\.\s+DRAFT$/);
    expect(words.blocks.find((b) => b.as === 'aside')).toBeTruthy();
  });

  it('says where each character stands, so that it can be marked', () => {
    const words = page(...lines(60, 100, ['The tide came in under-', 'neath the bridge.']));
    const at = words.text.indexOf('neath');
    const piece = words.pieces[words.pieceOf[at]];
    expect(piece.str.slice(words.charOf[at], words.charOf[at] + 5)).toBe('neath');
    expect(words.lines[1].start).toBe(at);
  });

  it('knows a page without words', () => {
    expect(hasWords(page())).toBe(false);
    expect(hasWords(page(['\ue001\ue002\ue003', 60, 100]))).toBe(false);
    expect(hasWords(page(['Words', 60, 100]))).toBe(true);
  });
});

describe('what stands on every page', () => {
  const about = ['boats', 'nets', 'the weather', 'an old bell', 'the ferry', 'winter light'];
  const pages = about.map((it, i) => page(['The Quiet Harbour', 60, 40], ...lines(60, 100, [`This page speaks of ${it}, and`, `of what people say about ${it}.`]), [String(i + 11), 160, 770]));
  it('is left out, page numbers too, and the text is not', () => {
    const edges = pages.map((p, i) => edgesOf(i + 1, p));
    const out = furnitureOf(edges[2], edges, 6);
    expect(plainWords(pages[2], out)).toBe('This page speaks of the weather, and of what people say about the weather.');
  });
  it('is given on the first page it stands on, unless it only says the title', () => {
    const edges = pages.map((p, i) => edgesOf(i + 1, p));
    expect(plainWords(pages[0], furnitureOf(edges[0], edges, 6))).toMatch(/^The Quiet Harbour\n+This page[^]*boats\.$/);
    expect(plainWords(pages[0], furnitureOf(edges[0], edges, 6, { every: true }))).toMatch(/^This page/);
    expect(plainWords(pages[0], furnitureOf(edges[0], edges, 6, { said: 'The quiet harbour' }))).toMatch(/^This page/);
  });
  const given = (heads: Item[][], count = heads.length): string[] => {
    const made = heads.map((head, i) => page(...head, ...lines(60, 100, [`This page speaks of ${about[i % 6]}, and`, `of what people say about ${about[i % 6]}.`])));
    const edges = made.map((p, i) => edgesOf(i + 1, p));
    return made.map((p, i) => plainWords(p, furnitureOf(edges[i], edges, count)));
  };
  it('is no line whose figures change: an invoice, an exercise, an amount', () => {
    const invoices = given(Array.from({ length: 6 }, (_, i): Item[] => [[`Invoice number ${1001 + i}`, 60, 40], ['Total due', 60, 740], [`${120 + i}.00 EUR`, 400, 740], [`Page ${i + 1} of 6`, 280, 770]]));
    invoices.forEach((said, i) => {
      expect(said).toContain(`Invoice number ${1001 + i}`);
      expect(said).toContain(`${120 + i}.00 EUR`);
      expect(said).not.toContain('of 6');
    });
    given(Array.from({ length: 6 }, (_, i): Item[] => [[`Exercise ${i + 1}`, 60, 40]])).forEach((said, i) => expect(said).toMatch(new RegExp(`^Exercise ${i + 1}\n`)));
    // Far from its words the number still belongs to them, and an amount is given also when it is the same on every page.
    given(Array.from({ length: 6 }, (_, i): Item[] => [['Invoice no.', 60, 40], [String(i + 1), 300, 40], ['To pay 95.00 EUR', 60, 770]])).forEach((said, i) => expect(said).toMatch(new RegExp(`^Invoice no\\. ${i + 1}\n[^]*To pay 95\\.00 EUR$`)));
  });
  it('is a running head with the page number beside it', () => {
    const [first, second, third] = given(Array.from({ length: 6 }, (_, i): Item[] => [['The Quiet Harbour', 60, 40], [String(i + 11), 500, 40]]));
    expect(first).toMatch(/^The Quiet Harbour 11\n/);
    expect(second).toMatch(/^This page/);
    expect(third).toMatch(/^This page/);
  });
  it('is what a short file says about itself, once', () => {
    const [first, second] = given([[['Example Bank, account 4021 2287', 60, 40]], [['Example Bank, account 4021 2287', 60, 40]]]);
    expect(first).toMatch(/^Example Bank, account 4021 2287\n/);
    expect(second).toMatch(/^This page/);
  });
  it('is kept when it stands there once', () => {
    const edges = [edgesOf(1, pages[0])];
    expect(plainWords(pages[0], furnitureOf(edges[0], edges, 1))).toContain('The Quiet Harbour');
  });
});
