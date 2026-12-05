// How many pages a Director draft plans (shared by the server draft and the client's planning quote): stated counts,
// format lines, length words in every voice and a kids book's own length (KID-3). Synthetic ideas only.
import { describe, expect, it } from 'vitest';
import { bookShapeFor } from './bookShape';
import { DEFAULT_FORMAT, createEmptyDoc } from './doc';
import { GROWN_LENGTHS, draftPageCount, formatUntouched, lengthWordOf, statedPageCount, youngAsk } from './draftLength';

const fresh = { format: DEFAULT_FORMAT };

describe('statedPageCount', () => {
  it('reads an explicit length, the last one said winning', () => {
    expect(statedPageCount('An 8 page comic about a tidal clock')).toBe(8);
    expect(statedPageCount('a four-page picture book')).toBe(4);
    expect(statedPageCount('a 4 page comic … actually make it 8 pages')).toBe(8);
    expect(statedPageCount('I want 100 pages!')).toBe(100);
    expect(statedPageCount('I’d like twelve pages')).toBe(12);
  });

  it('leaves ordinary narrative numbers alone', () => {
    expect(statedPageCount('Three sisters find 8 keys on page 3')).toBeUndefined();
    expect(statedPageCount('She read 40 pages of her diary')).toBeUndefined();
  });
});

describe('lengthWordOf', () => {
  it('short, quick and bedtime mean Short; long and chapter mean Long', () => {
    for (const t of ['a short story about a fox', 'a quick comic about rain', 'a bedtime story', 'keep it short', 'short and sweet please'])
      expect(lengthWordOf(t), t).toBe('short');
    for (const t of ['a long adventure about a fox', 'a longer comic', 'a chapter book about pirates', 'make it long', 'with chapters'])
      expect(lengthWordOf(t), t).toBe('long');
  });

  it('never reads "long ago", "chapter 3" or a short character', () => {
    for (const t of ['once, long ago, a fox', 'chapter 3 begins at sea', 'a short wizard and a tall knight', 'it takes a long time', ''])
      expect(lengthWordOf(t), t).toBeUndefined();
  });

  it('the last length said wins', () => {
    expect(lengthWordOf('a short story… no, make it long')).toBe('long');
    expect(lengthWordOf('a long comic, actually keep it short')).toBe('short');
  });
});

describe('draftPageCount', () => {
  it('a stated count or a format line wins; otherwise the comic’s own count', () => {
    expect(draftPageCount(fresh, 'An 8 page comic about a tidal clock.', 40)).toBe(8);
    expect(draftPageCount(fresh, 'A tidal clock.\nFormat: 12-page manga, portrait, right to left.', 40)).toBe(12);
    expect(draftPageCount(fresh, 'A lighthouse keeper finds a letter.', 40)).toBe(DEFAULT_FORMAT.pageCount);
    expect(draftPageCount({ format: { ...DEFAULT_FORMAT, pageCount: 10 } }, 'A lighthouse keeper.', 40)).toBe(10);
    expect(draftPageCount(fresh, 'A 30 page comic.', 20)).toBe(20);
  });

  it('length words work for grown-ups too (Short 4, Long 12)', () => {
    expect(GROWN_LENGTHS).toEqual([4, 6, 12]);
    expect(draftPageCount(fresh, 'A short story about a jazz club.', 40)).toBe(4);
    expect(draftPageCount(fresh, 'A long saga about a jazz club.', 40)).toBe(12);
    expect(draftPageCount(fresh, 'A long saga about a jazz club.', 10)).toBe(10);
  });

  it('a kids book with no length said takes its shape’s length, only while the format is untouched', () => {
    const idea = 'A bedtime story for my 5-year-old about a sleepy owl';
    const shape = bookShapeFor(createEmptyDoc('d'), 'balanced', idea);
    expect(draftPageCount(fresh, idea, 40, shape)).toBe(4);
    const kids = bookShapeFor(createEmptyDoc('d'), 'balanced', 'A comic for kids about robots');
    expect(draftPageCount(fresh, 'A comic for kids about robots', 40, kids)).toBe(6);
    expect(draftPageCount(fresh, 'A long comic for kids about robots', 40, kids)).toBe(8);
    // A format the person changed is theirs: the shape never overrides it.
    expect(draftPageCount({ format: { ...DEFAULT_FORMAT, pageCount: 10 } }, 'A comic for kids about robots', 40, kids)).toBe(10);
  });

  it('a young creator’s ask above 8 is clamped to 12; the format line is the Library’s, never clamped', () => {
    const young = bookShapeFor(createEmptyDoc('d'), 'young', 'I want 100 pages about my cat');
    expect(draftPageCount(fresh, 'I want 100 pages about my cat', 40, young)).toBe(12);
    expect(draftPageCount(fresh, 'A cat.\nFormat: 16-page comic, portrait, left to right.', 40, young)).toBe(16);
    expect(youngAsk(100, true)).toBe(12);
    expect(youngAsk(8, true)).toBe(8);
    expect(youngAsk(100, false)).toBe(100);
  });
});

describe('formatUntouched', () => {
  it('the default format (any language) is untouched; any other choice is the person’s', () => {
    expect(formatUntouched(DEFAULT_FORMAT)).toBe(true);
    expect(formatUntouched({ ...DEFAULT_FORMAT, language: 'hi' })).toBe(true);
    expect(formatUntouched({ ...DEFAULT_FORMAT, pageCount: 8 })).toBe(false);
    expect(formatUntouched({ ...DEFAULT_FORMAT, kind: 'manga' })).toBe(false);
  });
});
