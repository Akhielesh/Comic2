// @vitest-environment node
// Text and code as lines: what is a chapter, which lines belong together, and places that stay where they are.
import { describe, expect, it } from 'vitest';
import type { FindHit } from '../../../services/reader/types';
import { LineDoc } from './lineDoc';
import { RowHeights, stretchOf } from './rowHeights';

const text = (words: string, more = {}) => new LineDoc({ text: words, as: 'text', ...more });
const code = (words: string) => new LineDoc({ text: words, as: 'code' });
const all = async (doc: LineDoc, words: string, matchCase = false): Promise<FindHit[]> => {
  const hits: FindHit[] = [];
  for await (const hit of doc.find(words, { signal: new AbortController().signal, matchCase })) hits.push(hit);
  return hits;
};

const NOVEL = `THE HARBOUR

Chapter 1: The bell

The bell had not been rung since the winter of the long
frost, and nobody in the town could say who was meant to
ring it now that the keeper had gone away to the islands.

  "Then we will wait," said the girl, and she sat down upon
the wall to look at the water going out over the stones.

Chapter 2
The boat

It was a small boat, and it had been painted so many times
that nobody knew what colour the wood beneath it had been
before the first of those winters came over the sea.
`;

describe('lines', () => {
  it('counts them as an editor does, whatever ends them', () => {
    for (const words of ['one\ntwo\nthree', 'one\r\ntwo\r\nthree\r\n', 'one\rtwo\rthree']) {
      const doc = code(words);
      expect(doc.lines).toBe(3);
      expect(doc.text.slice(doc.lineFrom(2), doc.lineTo(2))).toBe('two');
      expect(doc.lineAt(doc.text.indexOf('three') + 2)).toBe(3);
    }
    expect(code('').lines).toBe(1);
  });

  it('leaves the end out of a file that is too long, at the end of a line, and says how much', () => {
    const doc = new LineDoc({ text: 'a line of words\n'.repeat(100), as: 'text' }, 330);
    expect(doc.text.endsWith('words')).toBe(true);
    expect(doc.text.length).toBeLessThanOrEqual(330);
    expect(doc.text.length + doc.left).toBe(1600);
  });

  it('cuts a line without an end into rows and never in the middle of a letter', () => {
    const doc = code('\u{1f30a}'.repeat(5_000));
    const rows = doc.rows('lines');
    expect(rows.count).toBeGreaterThan(4);
    expect(rows.line[1]).toBe(0);
    for (let i = 0; i < rows.count; i += 1) expect(doc.text.charCodeAt(rows.from[i]) >> 10).toBe(0xd83c >> 10);
    expect(rows.to[rows.count - 1]).toBe(doc.text.length);
  });

  it('is done at once with eight million letters and no space between them, and else ends a row at a space', () => {
    const long = code('a'.repeat(8_000_000));
    const from = performance.now();
    expect(long.rows('lines').count).toBe(4000);
    expect(performance.now() - from).toBeLessThan(1500);
    const words = code('some words '.repeat(1000));
    const rows = words.rows('lines');
    for (let i = 0; i < rows.count - 1; i += 1) expect(words.text[rows.to[i] - 1]).toBe(' ');
  });
});

describe('a text whose lines were broken by hand', () => {
  const doc = text(NOVEL);

  it('has its paragraphs put together, and is copied that way', () => {
    expect(doc.broken).toBeGreaterThan(40);
    const rows = doc.rows('flowing');
    const row = doc.rowAt(rows, doc.text.indexOf('The bell had'));
    expect(doc.text.slice(rows.from[row], rows.to[row])).toMatch(/^The bell had[\s\S]*islands\.$/);
    expect(doc.copied(rows.from[row], rows.to[row], 'flowing')).not.toContain('\n');
    expect(doc.copied(rows.from[row], rows.to[row], 'lines')).toContain('\n');
  });

  it('finds its chapters, with the name below the number', () => {
    expect(doc.outline.map((h) => h.title)).toEqual(['Chapter 1: The bell', 'Chapter 2. The boat']);
    expect(doc.label(doc.text.indexOf('It was a small'))).toBe('Chapter 2. The boat');
  });

  it('leaves verse, lists and columns as they are', () => {
    const verse = text('The sea went out\nand would not say\nwhere it had been\nthe whole long day\n\nand then came in\n'.repeat(4));
    expect(verse.rows('flowing').count).toBe(verse.rows('lines').count);
    const table = text('name        age   town\n'.repeat(12));
    expect(table.even).toBe(true);
    expect(table.outline).toEqual([]);
  });

  it('leaves the lines of a log as they are: each one ends its own sentence', () => {
    const log = text('Harbour log, week 12\n\nMonday: low water at 6:10. Two boats aground on the bar.\nTuesday: wind from the south west, no landings at all.\nWednesday: the lamp on the east pier was changed.\nThursday: fog until noon. The bell was rung.\n');
    expect(log.broken).toBe(0);
    expect(log.rows('flowing').count).toBe(log.rows('lines').count);
  });

  it('does not take a sentence for a chapter', () => {
    expect(text('Chapter 3 was the hardest to write.\n\nMore words here.\n').outline).toEqual([]);
  });
});

describe('places', () => {
  const doc = text(NOVEL);

  it('knows a passage again where it stands, also when the spaces are others', () => {
    const at = doc.text.indexOf('nobody knew');
    const passage = doc.passage(at, at + 30)!;
    expect(passage.label).toBe('Chapter 2. The boat');
    expect(doc.locate(passage)).toEqual([at, at + passage.text.length]);
    const loose = doc.locate({ text: 'the water going out over the stones', from: { in: 'words', offset: 0 } })!;
    expect(doc.text.slice(...loose)).toBe('the water going out over the stones');
    const over = doc.locate({ text: 'the town could say who was meant to ring it', from: { in: 'words', offset: 3 } })!;
    expect(doc.text.slice(...over).replace(/\s+/g, ' ')).toBe('the town could say who was meant to ring it');
    expect(doc.locate({ text: 'words that are not here', from: { in: 'words', offset: 3 } })).toBeNull();
  });

  it('takes the one with the same words before it when it is there twice', () => {
    const twice = text('red door here\n'.repeat(3) + 'blue door here\n' + 'red door here\n'.repeat(3));
    const at = twice.text.indexOf('blue door') + 5;
    expect(twice.locate({ text: 'door here', before: 'blue ', from: { in: 'words', offset: 0 } })).toEqual([at, at + 9]);
  });

  it('names lines in code', () => {
    const doc = code('const a = 1;\nconst b = 2;\nconst c = 3;');
    expect(doc.passage(0, 20)).toMatchObject({ label: 'Lines 1 to 2', from: { in: 'line', line: 1 } });
    expect(doc.passage(13, 20)).toMatchObject({ label: 'Line 2' });
    const sums = new LineDoc({ text: 'a = 1\ntotal = total + total\ntotal = 0\n', as: 'code' });
    for (let at = sums.text.indexOf('total'); at >= 0; at = sums.text.indexOf('total', at + 1)) {
      const { text, from, nth } = sums.passage(at, at + 5)!;
      expect(sums.locate({ text, from, nth })).toEqual([at, at + 5]);
    }
    expect(doc.passage(12, 13)).toBeNull();
  });

  it('gives words to read aloud a stretch at a time, to the end', () => {
    const long = text(NOVEL.repeat(40));
    let place = { in: 'words', offset: 0 } as Parameters<LineDoc['wordsFrom']>[0] | null;
    let said = 0;
    let turns = 0;
    while (place && turns < 100) {
      const got = long.wordsFrom(place);
      said += got.text.length;
      place = got.next;
      turns += 1;
    }
    expect(place).toBeNull();
    expect(turns).toBeGreaterThan(2);
    expect(said).toBeGreaterThan(long.text.length * 0.95);
  });
});

describe('finding', () => {
  it('finds words without their accents and in any case, and as typed when asked', async () => {
    const doc = text('The Café by the sea.\nA cafe\u0301 in town.\nNo cafe here.');
    const hits = await all(doc, 'cafe');
    expect(hits.map((h) => h.match.normalize('NFC'))).toEqual(['Café', 'café', 'cafe']);
    expect(await all(doc, 'Café', true)).toHaveLength(1);
    expect(doc.locate({ text: hits[1].match, before: hits[1].before, from: hits[1].place })).toEqual([Number(hits[1].id), Number(hits[1].id) + hits[1].match.length]);
  });

  it('finds what lies over the edge between two parts of a long file, once', async () => {
    const doc = code('x'.repeat(59_990) + ' the needle in it ' + 'y'.repeat(70_000));
    expect(await all(doc, 'needle in it')).toHaveLength(1);
  });
});

describe('heights', () => {
  it('knows where each stretch begins and finds it again', () => {
    const doc = code('line\n'.repeat(1_000));
    const rows = doc.rows('lines');
    const heights = new RowHeights(doc, rows, 'lines', stretchOf('lines'), { letters: 0, row: 20 });
    expect(heights.above(heights.count)).toBe(rows.count * 20);
    expect(heights.at(heights.above(7) + 1)).toBe(7);
    expect(heights.set(3, 900)).toBe(true);
    expect(heights.set(3, 900)).toBe(false);
    expect(heights.above(4)).toBe(3 * 800 + 900);
  });
});
