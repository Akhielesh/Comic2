import { describe, expect, it } from 'vitest';
import type { ArticleBlock } from '../../../../shared/article';
import { askAbout, findInArticle, firstLines, minutesLeft, piecesOf, quoteWithSource, spokenBlocks } from './articleText';
import { DEFAULT_LOOK, lookStyle, parseLook } from './readerLook';

const blocks: ArticleBlock[] = [
  { type: 'h', text: 'The night ferry' },
  { type: 'p', text: 'The ferry sails at nine.', spans: [{ text: 'The ' }, { text: 'fer', href: 'https://port.test' }, { text: 'ry sails at nine.' }] },
  { type: 'list', text: 'Café on deck\nCabins', items: [{ text: 'Café on deck' }, { text: 'Cabins' }] },
  { type: 'table', text: 'x', head: ['Day', 'Ferry'], rows: [['Mon', '9 pm']] },
  { type: 'img', text: 'The ferry', src: 'https://port.test/a.jpg', caption: 'The ferry at the quay' },
  { type: 'code', text: 'ferry()' }
];

describe('finding words in an article', () => {
  it('looks everywhere the page shows words, across links, whatever the case or accent', () => {
    expect(findInArticle(blocks, 'FERRY').map((f) => [f.block, f.unit])).toEqual([[0, 0], [1, 0], [3, 2], [4, 0], [5, 0]]);
    expect(findInArticle(blocks, 'cafe')).toEqual([{ block: 2, unit: 0, at: 0, end: 4 }]);
    expect(findInArticle(blocks, '  ')).toEqual([]);
  });

  it('cuts the text where a match and a link cross', () => {
    const p = blocks[1] as Extract<ArticleBlock, { type: 'p' }>;
    expect(piecesOf(p, [{ at: 4, end: 9, match: 0 }])).toEqual([
      { text: 'The ' },
      { text: 'fer', href: 'https://port.test', match: 0 },
      { text: 'ry', match: 0 },
      { text: ' sails at nine.' }
    ]);
  });
});

describe('words that leave the article', () => {
  const from = { title: 'The night ferry', source: 'Port Post', url: 'https://port.test/a' };
  it('carry their source', () => {
    expect(quoteWithSource('The ferry\n  sails', from)).toBe('“The ferry sails”\nThe night ferry, Port Post\nhttps://port.test/a');
  });
  it('become a question the person finishes', () => {
    expect(askAbout(from)).toBe('About “The night ferry” (Port Post): https://port.test/a\n\n');
    expect(askAbout(from, 'sails at nine')).toContain('> sails at nine');
  });
  it('are read aloud without pictures, tables and code', () => {
    expect(spokenBlocks(blocks)).toEqual([
      { block: 0, text: 'The night ferry.' },
      { block: 1, text: 'The ferry sails at nine.' },
      { block: 2, text: 'Café on deck. Cabins.' }
    ]);
  });
});

it('says how long is left', () => {
  expect(minutesLeft(6, 0)).toBe(6);
  expect(minutesLeft(6, 0.5)).toBe(3);
  expect(minutesLeft(6, 1)).toBe(0);
  expect(minutesLeft(undefined, 0.2)).toBe(0);
});

it('the first lines end on a whole word', () => {
  const text = 'The ferry sails every night at nine and comes back in the morning, whatever the weather is like.';
  expect(firstLines({ url: 'https://a.test', host: 'a.test', ok: true, blocks: [{ type: 'p', text }] }, 40)).toBe('The ferry sails every night at nine and…');
});

describe('the look of the page', () => {
  it('a stored look with a value nobody knows falls back to the usual one', () => {
    expect(parseLook({ size: 99, face: 'comic', width: 'wide', spacing: 1, tone: 'paper' })).toEqual({ ...DEFAULT_LOOK, width: 'wide', tone: 'paper' });
    expect(parseLook('large')).toBeUndefined();
  });
  it('a paper of its own restates every ink on it', () => {
    const style = lookStyle({ ...DEFAULT_LOOK, tone: 'night' }) as Record<string, string>;
    expect(style['--ds-canvas']).toBe('var(--ds-reader-room)');
    expect(style['--ds-muted']).toContain('var(--ds-reader-room)');
    expect(lookStyle(DEFAULT_LOOK)).not.toHaveProperty('--ds-canvas');
  });
});
