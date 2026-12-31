// How many pages a Director draft plans (shared by the server draft and the client's planning quote): stated counts,
// format lines, length words in every voice and a kids book's own length (KID-3). Synthetic ideas only.
import { describe, expect, it } from 'vitest';
import { bookShapeFor } from './bookShape';
import { DEFAULT_FORMAT, createEmptyDoc } from './doc';
import { GROWN_LENGTHS, draftPageCount, formatUntouched, lengthWordOf, statedPageCount, statedPageRange, youngAsk } from './draftLength';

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
    expect(statedPageCount('He tore 3 pages from the ledger, and ran')).toBeUndefined();
  });

  it('reads a count said with a kind of story, or on its own, so it beats the length words', () => {
    expect(statedPageCount('A 6-page bedtime story about a shy dragon for my 5-year-old')).toBe(6);
    expect(statedPageCount('An 8-page bedtime story')).toBe(8);
    expect(statedPageCount('A 10-page short story about a lighthouse keeper')).toBe(10);
    expect(statedPageCount('A bedtime story for my 5-year-old, 8 pages please')).toBe(8);
    expect(statedPageCount('A sleepy owl. 6 pages.')).toBe(6);
    expect(statedPageCount('A fox and a hen, about 10 pages long')).toBe(10);
  });
});

describe('a length said as a range', () => {
  it('asks for its middle, and the range is kept', () => {
    for (const [text, min, max, middle] of [
      ['make it 15-20 pages', 15, 20, 18],
      ['A 15–20 page comic about a tidal clock', 15, 20, 18],
      ['a sleepy owl, 10 to 12 pages please', 10, 12, 11],
      ['I want it between 6 and 8 pages', 6, 8, 7],
      ['keep it to six to eight pages', 6, 8, 7]
    ] as const) {
      expect(statedPageRange(text), text).toEqual({ min, max });
      expect(statedPageCount(text), text).toBe(middle);
    }
    expect(draftPageCount(fresh, 'A 15-20 page comic about a tidal clock', 40)).toBe(18);
  });

  it('one count is no range, and the last length said still wins', () => {
    expect(statedPageRange('a four-page picture book')).toBeUndefined();
    expect(statedPageRange('a twenty-five page comic')).toBeUndefined();
    expect(statedPageCount('a twenty-five page comic')).toBe(25);
    expect(statedPageRange('make it twenty-five to thirty pages')).toEqual({ min: 25, max: 30 });
    expect(statedPageRange('15-20 pages, no, make it 8 pages')).toBeUndefined();
    expect(statedPageCount('15-20 pages, no, make it 8 pages')).toBe(8);
    expect(statedPageCount('Three sisters read pages 3 to 5')).toBeUndefined();
    expect(statedPageCount('He tore 3 to 5 pages from the ledger, and ran')).toBeUndefined();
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

  it('only where the person asks: never inside quoted speech, a script line, an idiom or a title', () => {
    for (const t of [
      'MARLOWE: "It\'s a long story, kid."',
      'MARLOWE: It\'s a long story, kid.',
      'He says "it was a long night in the city" and leaves.',
      'It was long past bedtime when the shots rang out',
      'Three chapters and a prologue, set in Lisbon',
      'The final chapter of the saga',
      'Based on the short story by my grandfather',
      'He tells a long story about the war',
      'Long story short, the heist fails',
      'A noir: it\'s a long story how she got here',
      'PAGE 1\nPANEL 1: A long road at night.'
    ])
      expect(lengthWordOf(t), t).toBeUndefined();
  });

  it('a stated count beats the words around it', () => {
    expect(draftPageCount(fresh, 'A 6-page bedtime story about a shy dragon for my 5-year-old', 40)).toBe(6);
    expect(draftPageCount(fresh, 'A 10-page short story about a lighthouse keeper', 40)).toBe(10);
    expect(draftPageCount(fresh, 'A bedtime story for my 5-year-old, 8 pages please', 40)).toBe(8);
    // A grown-up's noir script with a long story in its dialogue plans the comic's own count.
    expect(draftPageCount(fresh, 'MARLOWE: "It\'s a long story, kid."', 40)).toBe(DEFAULT_FORMAT.pageCount);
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

describe('statedPageCount reads the ways people really type a length', () => {
  it.each([
    'a comic with about 14 pages about a robot', 'roughly 14 pages', '14pages', '14 pgs', 'I need 14 pages', 'make me 14 pages', 'it should be 14 pages', 'I want it to be 14 pages',
    '14 pages including the cover', '14 pages with a cover', 'at least 14 pages', 'no more than 14 pages', 'it has to be 14 pages', 'can you make it into 14 pages', 'make the comic 14 pages',
    '14 pages of a robot learning to dance', 'total 14 pages', 'total pages: 14', 'page count 14', 'Pages: 14, in colour', 'let’s do 14 pages', 'go for 14 pages', '14-pager', 'a 14 pages long comic', 'comic 14 pages',
    'fourteen pages please', 'around fourteen pages with a front cover and a back cover', 'I would like to have 14 pages', 'I want 14 pages for this', 'a comic about a dog. 14 pages. funny'
  ])('%s', (text) => expect(statedPageCount(text)).toBe(14));
  it('a dozen is 12', () => expect(statedPageCount('a dozen pages')).toBe(12));
  it.each([
    'she read 40 pages of her diary', 'he tears out 3 pages of the book', 'redraw 2 pages', 'the first 3 pages are great', 'the book in the story has 300 pages', 'a wizard with a 500 page spellbook', 'make 2 pages darker',
    'the last 2 pages need more action', 'write 3 more pages', 'add 4 pages', 'remove 2 pages', 'on pages 3 and 4', 'He finds 12 pages with strange drawings', 'I need 2 pages redrawn', 'make it 2 pages longer', 'make it 4 pages shorter please',
    'redraw pages: 3', 'pages: 3, 4 are dark', 'only 2 pages are done', 'make me 2 pages darker', 'I need 2 pages with more action', 'we need 2 pages that show the chase', 'give me 2 pages in another style', '2 pages of a fight'
  ])('%s asks for no length', (text) => expect(statedPageCount(text)).toBeUndefined());
});

describe('formatUntouched', () => {
  it('the default format (any language) is untouched; any other choice is the person’s', () => {
    expect(formatUntouched(DEFAULT_FORMAT)).toBe(true);
    expect(formatUntouched({ ...DEFAULT_FORMAT, language: 'hi' })).toBe(true);
    expect(formatUntouched({ ...DEFAULT_FORMAT, pageCount: 8 })).toBe(false);
    expect(formatUntouched({ ...DEFAULT_FORMAT, kind: 'manga' })).toBe(false);
  });
});
