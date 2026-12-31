import { describe, expect, it } from 'vitest';
import { around, findIn, fold, locate } from './pdfFind';

const hits = (page: string, words: string, matchCase = false): string[] => findIn(fold(page, matchCase), words, matchCase).map(({ from, to }) => page.slice(from, to));

describe('finding words on a page', () => {
  it('takes no notice of case, accents and the shape of a quotation mark, and gives back the page\'s own words', () => {
    expect(hits('Café CAFE cafe\u0301', 'cafe')).toEqual(['Café', 'CAFE', 'cafe\u0301']);
    expect(hits('He said \u201cIt\u2019s time\u201d.', '"it\'s time"')).toEqual(['\u201cIt\u2019s time\u201d']);
    expect(hits('Straße und Strasse', 'strasse')).toEqual(['Straße', 'Strasse']);
    expect(hits('Harbour harbour', 'Harbour', true)).toEqual(['Harbour']);
  });

  it('finds a word that the end of a line cut in two, with or without its hyphen', () => {
    expect(hits('the under-\nstanding of it', 'understanding')).toEqual(['under-\nstanding']);
    expect(hits('a well-known place', 'wellknown')).toEqual(['well-known']);
    expect(hits('a well-known place', 'well-')).toEqual(['well']);
    expect(hits('from 10-20 and 1020', '1020')).toEqual(['1020']);
  });

  it('reads over line ends, wide spaces and the bars of a table', () => {
    expect(hits('the tide\nrises  twice', 'tide rises twice')).toEqual(['tide\nrises  twice']);
    expect(hits('Rent\t441', 'rent | 441')).toEqual(['Rent\t441']);
  });

  it('leaves vowel points out where they only colour a letter, and keeps them where they are one', () => {
    expect(hits('\u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05dd', '\u05e9\u05dc\u05d5\u05dd')).toHaveLength(1);
    expect(hits('\u0643\u0650\u062a\u064e\u0627\u0628', '\u0643\u062a\u0627\u0628')).toHaveLength(1);
    expect(hits('\u0915\u093f', '\u0915\u0940')).toHaveLength(0);
  });

  it('finds nothing for nothing', () => {
    expect(hits('some words', '   ')).toEqual([]);
    expect(findIn(fold(''), 'word')).toEqual([]);
  });

  it('shows a hit with a few whole words on either side', () => {
    const page = `${'lead '.repeat(30)}the harbour stone${' tail'.repeat(30)}`;
    const from = page.indexOf('harbour');
    const { before, match, after } = around(page, { from, to: from + 7 });
    expect(match).toBe('harbour');
    expect(before).toMatch(/^lead (?:lead )*the $/);
    expect(after).toMatch(/^ stone(?: tail)+$/);
    expect(before.length + after.length).toBeLessThan(100);
  });
});

describe('finding a passage again', () => {
  const page = 'One tide rises. The boats wait. One tide falls. The boats leave.';
  const at = (text: string, more: { before?: string; after?: string; down?: number } = {}, downOf?: (n: number) => number) => locate(fold(page), { text, ...more }, downOf);

  it('tells the same words apart by what stands around them, then by how far down they were', () => {
    expect(at('One tide', { after: ' falls' })?.from).toBe(page.lastIndexOf('One tide'));
    expect(at('The boats', { before: 'falls. ' })?.from).toBe(page.lastIndexOf('The boats'));
    expect(at('One tide', { down: 0.9 }, (n) => n / page.length)?.from).toBe(page.lastIndexOf('One tide'));
  });

  it('knows a passage that begins or ends on this page only', () => {
    expect(at('The boats leave. In the morning the harbour was empty and the square was quiet again.')).toMatchObject({ whole: 'start', to: page.length });
    expect(at('Nobody was on the quay when the light came up over the water. One tide rises.')).toMatchObject({ whole: 'end', from: 0 });
    expect(at('Something else entirely')).toBeNull();
  });
});
