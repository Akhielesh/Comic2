import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { layoutPage, type PageWords, type RawText } from '../../../services/reader/pdfLayout';
import { Ruler } from './pdfRuler';

/** Every letter is half its size wide, so what is measured can be reckoned. */
beforeAll(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    const pen = { font: '', measureText: (words: string) => ({ width: (words.length * parseFloat(pen.font)) / 2 }) };
    return pen;
  }) as never);
});
afterAll(() => vi.restoreAllMocks());

const HIGH = 800;
const line = (str: string, x: number, down: number, width = str.length * 5): RawText => ({ str, dir: 'ltr', width, height: 10, fontName: 'body', transform: [10, 0, 0, 10, x, HIGH - down] });
const page = (...items: RawText[]): PageWords => layoutPage({ items, styles: {} }, { width: 600, height: HIGH, transform: [1, 0, 0, -1, 0, HIGH] });
const spanOf = (words: PageWords, text: string) => {
  const from = words.text.indexOf(text);
  return { from, to: from + text.length };
};

describe('bars over the words', () => {
  const words = page(line('the quiet harbour', 100, 100), line('in the evening', 100, 112));
  const ruler = new Ruler();

  it('cover the letters that were meant and no others', () => {
    const [bar, ...more] = ruler.strips(words, spanOf(words, 'quiet'));
    expect(more).toEqual([]);
    expect(bar).toMatchObject({ x: expect.closeTo(120, 1), length: expect.closeTo(25, 1), angle: 0 });
    expect(bar.y).toBeLessThan(100);
    expect(bar.y + bar.height).toBeGreaterThan(100);
  });

  it('are one for each line, and neither lie on one another nor leave a line of paper between them', () => {
    const [first, second, ...more] = ruler.strips(words, { from: 0, to: words.text.length });
    expect(more).toEqual([]);
    expect(first.y + first.height).toBeCloseTo(second.y, 3);
  });

  it('leave out the lines that are not part of the text', () => {
    expect(ruler.strips(words, { from: 0, to: words.text.length }, new Set([0]))).toHaveLength(1);
  });
});

describe('from a point to a place in the words', () => {
  const words = page(line('the quiet harbour', 100, 100), line('in the evening', 100, 112));
  const ruler = new Ruler();
  const at = (x: number, y: number): string => {
    const n = ruler.offsetAt(words, x, y);
    return `${words.text.slice(Math.max(0, n - 3), n)}|${words.text.slice(n, n + 3)}`;
  };

  it('takes the gap between two letters that is nearest', () => {
    expect(at(120.5, 98)).toBe('he |qui');
    expect(at(124, 98)).toBe('e q|uie');
  });
  it('takes the end of the line beside it, and the nearest line above and below the text', () => {
    expect(at(500, 98)).toMatch(/^our\|/);
    expect(at(10, 111)).toMatch(/\|in $/);
    expect(at(100, 700)).toMatch(/\|in $/);
  });
  it('goes there and back', () => {
    for (const word of ['quiet', 'harbour', 'evening']) {
      const { from, to } = spanOf(words, word);
      const [bar] = ruler.strips(words, { from, to });
      expect(ruler.offsetAt(words, bar.x + 0.2, bar.y + bar.height / 2)).toBe(from);
      expect(ruler.offsetAt(words, bar.x + bar.length - 0.2, bar.y + bar.height / 2)).toBe(to);
    }
  });
});

it('keeps the letters of a justified line and widens its spaces', () => {
  const words = page(line('a b c', 100, 100, 45));
  const ruler = new Ruler();
  ruler.arrived(['body']);
  const [bar] = ruler.strips(words, spanOf(words, 'b'));
  expect(bar).toMatchObject({ x: expect.closeTo(120, 1), length: expect.closeTo(5, 1) });
});

it('takes the places the drawing instructions tell', () => {
  const words = page(line('ab cd', 100, 100, 100));
  const ruler = new Ruler();
  const [piece] = words.pieces;
  expect(ruler.inDoubt(piece)).toBe(true);
  const letter = (from: number, to: number, says: string) => ({ from, to, says });
  ruler.tell(new Map([[piece, [[letter(0, 0.1, 'a'), letter(0.1, 0.2, 'b')], [letter(0.8, 0.9, 'c'), letter(0.9, 1, 'd')]]]]));
  expect(ruler.inDoubt(piece)).toBe(false);
  expect(ruler.strips(words, spanOf(words, 'cd'))[0]).toMatchObject({ x: expect.closeTo(180, 1), length: expect.closeTo(20, 1) });
});
