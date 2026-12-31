import { describe, expect, it } from 'vitest';
import { insideWords, wholeLineCut } from './preview';

const lines = (n: number, height = 20) => Array.from({ length: n }, (_, i) => ({ top: i * height, bottom: (i + 1) * height }));

describe('wholeLineCut', () => {
  it('leaves a card that fits alone', () => {
    expect(wholeLineCut(lines(10), 216)).toBeNull();
    expect(wholeLineCut([], 216)).toBeNull();
    // The row that says "Show all" takes more room than these two lines would.
    expect(wholeLineCut(lines(12), 216)).toBeNull();
  });

  it('ends under the last line that fits whole', () => {
    expect(wholeLineCut(lines(30), 216)).toBe(200);
  });

  it('goes above a tile the cut would run through, and then above what that would cut', () => {
    // A row of two tiles from 150 to 290, and a tall picture beside the lines above it that ends at 170.
    expect(wholeLineCut([...lines(6), { top: 150, bottom: 290 }, { top: 130, bottom: 170 }], 216)).toBe(120);
  });

  it('cuts a picture that is taller than the preview, since there is nothing whole to show instead', () => {
    expect(wholeLineCut([{ top: 0, bottom: 600 }], 216)).toBe(216);
  });
});

describe('insideWords', () => {
  it('counts what the data holds, in its own words', () => {
    expect(insideWords({ title: 'Quiz', questions: [1, 2, 3, 4], tips: ['a'] })).toBe('4 questions, 1 tip');
    expect(insideWords({ activities: [1], practiceTests: [1, 2] })).toBe('1 activity, 2 practice tests');
  });

  it('says nothing when the data does not', () => {
    expect(insideWords({ title: 'x', tags: ['a'], items: [], data: [1] })).toBe('');
    expect(insideWords(null)).toBe('');
  });
});
