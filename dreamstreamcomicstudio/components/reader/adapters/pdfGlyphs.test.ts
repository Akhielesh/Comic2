// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { assetFromDisk, makePdf } from '../../../tests/pdfMade';
import { openPdf } from '../../../services/reader/pdfEngine';
import { readPage } from '../../../services/reader/pdfText';
import type { Piece } from '../../../services/reader/pdfLayout';
import { glyphsIn, glyphsOf, lettersOf, wordsAlong, type Glyph } from './pdfGlyphs';

const OPS = { save: 1, restore: 2, transform: 3, beginText: 4, setTextMatrix: 5, setCharSpacing: 6, setWordSpacing: 7, setHScale: 8, setFont: 9, showText: 10, moveText: 11, paintFormXObjectBegin: 12, paintFormXObjectEnd: 13 };
const letter = (unicode: string, width = 500) => ({ unicode, width, isSpace: unicode === ' ' });
const read = (...orders: [keyof typeof OPS, ...unknown[]][]): Glyph[] =>
  glyphsIn({ fnArray: orders.map(([op]) => OPS[op]), argsArray: orders.map(([, ...args]) => args) }, OPS, [1, 0, 0, -1, 0, 800], (name) => (name === 'up' ? { vertical: true } : { fontMatrix: [0.001, 0, 0, 0.001, 0, 0] }));

describe('letters from the drawing instructions', () => {
  it('stand where the spacing, the shifts and the matrices put them', () => {
    const got = read(['save'], ['transform', 2, 0, 0, 2, 10, 0], ['beginText'], ['setFont', 'f', 10], ['setWordSpacing', 3], ['setTextMatrix', [1, 0, 0, 1, 5, 100]], ['showText', [letter('a'), -200, letter(' '), letter('b')]], ['restore'], ['beginText'], ['showText', [letter('c')]]);
    expect(got.map((g) => [g.says, g.x, g.y])).toEqual([['a', 20, 600], [' ', 34, 600], ['b', 50, 600]]);
    expect(got[0].toX).toBe(30);
  });
  it('leave upright writing out', () => {
    expect(read(['setFont', 'up', 10], ['beginText'], ['showText', [letter('a')]])).toEqual([]);
  });
  it('are compared without their joined forms and without marks', () => {
    expect(lettersOf('\ufedf\ufe8e \u0628\u064e')).toEqual(['\u0644', '\u0627', '\u0628']);
  });
});

describe('the words of a run', () => {
  const run = (str: string, more: Partial<Piece> = {}): Piece => ({ str, x: 100, y: 200, length: 100, size: 10, angle: 0, up: 0.8, down: 0.2, font: 'f', family: 'serif', rtl: false, vertical: false, ...more });
  const put = (words: string, x: number, step: number): Glyph[] => [...words].map((says, i) => ({ says, x: x + i * step, y: 200, toX: x + (i + 1) * step, toY: 200 }));

  it('are where they were drawn, as parts of the run', () => {
    const piece = run('ab cd');
    const words = wordsAlong([piece], [...put('ab', 100, 10), ...put('cd', 180, 10)]).get(piece)!;
    expect(words.map((w) => [w.map((l) => l.says).join(''), w[0].from, w[w.length - 1].to])).toEqual([['ab', 0, expect.closeTo(0.2, 5)], ['cd', expect.closeTo(0.8, 5), expect.closeTo(1, 5)]]);
  });
  it('are left alone when what was drawn says something else', () => {
    const piece = run('ab cd');
    expect(wordsAlong([piece], put('xyzq', 100, 25)).has(piece)).toBe(false);
  });
});

it('agrees with the page: each run begins and ends where its letters do', async () => {
  const open = await openPdf(makePdf({ pages: [{ lines: [[72, 100, 12, 'The quiet harbour'], [72, 140, 18, 'in the evening', 1]] }] }), { asset: assetFromDisk });
  const { page, words } = await readPage(open.pdf, 1);
  const found = wordsAlong(words.pieces, await glyphsOf(page, open.pdfjs.OPS as unknown as Record<string, number>));
  await open.close();
  expect(words.pieces.map((p) => found.get(p)?.length)).toEqual([3, 3]);
  for (const list of found.values()) {
    expect(list[0][0].from).toBeCloseTo(0, 2);
    expect(list[2][list[2].length - 1].to).toBeCloseTo(1, 2);
  }
});
