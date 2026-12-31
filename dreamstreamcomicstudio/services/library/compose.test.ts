// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { chooseWords, pagesNamed } from './compose';
import { indexPassages } from './passages';

// A book of 120 pages whose own numbers begin after 12 pages of Roman ones.
const book = indexPassages({ sections: Array.from({ length: 120 }, (_, i) => ({ index: i, label: i < 12 ? `Page ${i + 1} (p. x)` : `Page ${i + 1} (p. ${i - 11})`, at: `p:${i + 1}`, text: `Sheet ${i + 1}. ${'The tide went out and came in again over the stones. '.repeat(20)}` })) });
const marks = (question: string): string[] => [...chooseWords(book, question, 9_000).words.matchAll(/^\[(.+)\]$/gm)].map((m) => m[1]);

describe('a page the question names', () => {
  it('is taken from the words, in the languages people ask in', () => {
    expect(pagesNamed('what do pages 4 to 6 and p. 9 say')).toEqual([4, 5, 6, 9]);
    expect(pagesNamed('Was steht auf Seite 40?')).toEqual([40]);
    expect(pagesNamed('it has 40 pages')).toEqual([]);
  });
  it('goes along: the one with that number in the file, and the one with that number printed on it', () => {
    expect(marks('What does page 40 say?')).toEqual(expect.arrayContaining(['Page 40 (p. 28)', 'Page 52 (p. 40)']));
    expect(marks('What does page 118 say?')).toContain('Page 118 (p. 106)');
  });
});
