// "Their page" for the comic page(s) on screen (synthetic ids and paths only): a spread shows both pages' handwriting.
import { describe, expect, it } from 'vitest';
import { theirPagesHere } from './theirHere';

describe('theirPagesHere', () => {
  const map = { a: ['u/h1.webp'], b: ['u/h2.webp', 'u/h1.webp'], c: ['u/h3.webp'] };

  it('one page: its own handwritten pages', () => {
    expect(theirPagesHere(map, ['a'])).toEqual(['u/h1.webp']);
  });

  it('a spread: both pages, in reading order, each handwritten page once', () => {
    expect(theirPagesHere(map, ['a', 'b'])).toEqual(['u/h1.webp', 'u/h2.webp']);
    expect(theirPagesHere(map, ['b', 'c'])).toEqual(['u/h2.webp', 'u/h1.webp', 'u/h3.webp']);
  });

  it('nothing to show: no map, no pages on screen, or pages with no handwriting', () => {
    expect(theirPagesHere(undefined, ['a'])).toEqual([]);
    expect(theirPagesHere(map, [])).toEqual([]);
    expect(theirPagesHere(map, ['x', 'y'])).toEqual([]);
  });
});
