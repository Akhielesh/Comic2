// A document or a book in one line from first to last: contents, chapters, places from now and from before, find, marks and
// what is told of a passage, all without drawing anything.
import { describe, expect, it } from 'vitest';
import type { Block, Pages, TableRow, TextRun } from '../../../packages/platform-read/src/contract';
import { compareIds, comparePlaces } from '../../../services/reader/place';
import type { FindHit } from '../../../services/reader/types';
import { FlowDoc } from './flowDoc';
import { cutAt, FlowMarks } from './flowMarks';
import { fold, places, squeeze, unfold } from './flowWords';
import { shapeOf } from './tableShape';
import { partsOf } from './TurnedPages';

const run = (text: string, more: Partial<TextRun> = {}): TextRun => ({ text, ...more });
const text = (id: string, words: string): Block => ({ as: 'text', id, runs: [run(words)] });
const heading = (id: string, words: string, level: 1 | 2 = 1): Block => ({ as: 'heading', id, level, runs: [run(words)] });
const pages = (more: Partial<Pages>): Pages => ({ chapters: [], outline: [], notes: {}, pictures: {}, left: [], ...more });
const row = (id: string, cells: readonly string[], head = false): TableRow => ({ ...(head ? { head: true as const } : {}), cells: cells.map((words, i) => ({ blocks: [text(`${id}.${i}`, words)] })) });
const table = (id: string, rows: TableRow[], more: object = {}): Extract<Block, { as: 'table' }> => ({ as: 'table', id, rows, ...more });

/** Two parts of six chapters, each of four paragraphs. */
const book = (): FlowDoc => {
  const outline: Pages['outline'] = [];
  const chapters: Pages['chapters'] = [];
  for (let part = 1; part <= 2; part += 1) {
    const first = chapters.length;
    chapters.push({ id: `p${part}`, title: `Part ${part}`, blocks: [heading(`${first}`, `Part ${part}`)] });
    outline.push({ title: `Part ${part}`, depth: 0, block: `${first}` });
    for (let c = 1; c <= 6; c += 1) {
      const at = chapters.length;
      const title = `The ${['mill', 'ford', 'lamp', 'boat', 'well', 'road'][c - 1]} of part ${part}`;
      chapters.push({ id: `c${at}`, title, blocks: [heading(`${at}`, title), ...Array.from({ length: 4 }, (_, i) => text(`${at}.${i + 1}`, `Paragraph ${i + 1} of ${title}. ${'The water ran on. '.repeat(20)}`))] });
      outline.push({ title, depth: 1, block: `${at}` });
    }
  }
  return new FlowDoc(pages({ language: 'en', chapters, outline }), 'book');
};
const all = async (doc: FlowDoc, words: string, matchCase = false): Promise<FindHit[]> => {
  const hits: FindHit[] = [];
  for await (const hit of doc.find(words, { signal: new AbortController().signal, matchCase })) hits.push(hit);
  return hits;
};

describe('words as a reader means them', () => {
  it('capitals, accents, quotes, dashes and spaces do not matter, and the letters found are the text’s own', () => {
    const words = 'He said \u201cCaf\u00e9\u00a0\u2013 stra\u00dfe\u201d.';
    const f = fold(words);
    const [at] = places(f.text, fold('"cafe - STRASSE"').text);
    expect(unfold(f, at, at + fold('"cafe - STRASSE"').text.length, words.length)).toEqual([8, words.length - 1]);
    expect(fold('\u00c9t\u00e9', true).text).toBe('\u00c9t\u00e9');
  });
  it('a soft hyphen and the points of Hebrew and Arabic are not in the way', () => {
    expect(fold('fort\u00adgesetzt').text).toBe('fortgesetzt');
    expect(fold('\u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05dd').text).toBe('\u05e9\u05dc\u05d5\u05dd');
    expect(fold('\u0645\u064e\u0627\u0621').text).toBe('\u0645\u0627\u0621');
    expect(squeeze('a b\n| c').text).toBe('abc');
  });
});

describe('chapters and places', () => {
  it('counts the chapters inside the parts, not the parts', () => {
    const doc = book();
    expect(doc.spans).toHaveLength(12);
    expect(doc.outline[0].step).toBeUndefined();
    expect(doc.outline[1]).toMatchObject({ title: 'The mill of part 1', depth: 1, step: 0 });
    expect(doc.outline[8]).toMatchObject({ title: 'The mill of part 2', step: 6 });
  });
  it('knows the chapter one is in and how much of it is left', () => {
    const doc = book();
    const at = { in: 'block', block: '3.2' } as const;
    expect(doc.label(at)).toBe('The lamp of part 1');
    const span = doc.span(doc.lettersBefore(at))!;
    expect(span.index).toBe(2);
    const start = doc.span(doc.lettersBefore({ in: 'block', block: '3' }))!;
    expect(start.left).toBeGreaterThan(span.left);
    expect(doc.minutes(start.left)).toBeCloseTo(start.left / 1150);
  });
  it('a place that is gone opens at the block before it, and a place from an older reading near its words', () => {
    const doc = book();
    expect(doc.spot({ in: 'block', block: '3.9' })?.block).toBe('3.4');
    expect(doc.spot({ in: 'block', block: '3.1', offset: 99_999 })?.offset).toBe(doc.leaf('3.1')!.text.length);
    const before = doc.leaf('3.2')!;
    const near = doc.spot({ in: 'words', offset: before.at + 5 })!;
    expect(near.block).toBe('3.2');
    expect(near.offset).toBe(5);
    expect(doc.spot({ in: 'words', offset: 1e9 })?.block).toBe('13.4');
    expect(doc.spot({ in: 'page', page: 3 })).toBeNull();
    expect(new FlowDoc(pages({}), 'doc').spot({ in: 'words', offset: 3 })).toBeNull();
  });
  it('block ids stand in the order of the file, ten after nine', () => {
    expect(['10', '9.2', '2', '9.10', '9'].sort(compareIds)).toEqual(['2', '9', '9.2', '9.10', '10']);
    expect(comparePlaces({ in: 'block', block: '9', offset: 4 }, { in: 'block', block: '10' })).toBeLessThan(0);
  });
  it('the very beginning and the very end', () => {
    const doc = book();
    expect(doc.edge(false)).toEqual({ in: 'block', block: '0' });
    expect(doc.edge(true)).toEqual({ in: 'block', block: '13.4', offset: doc.leaf('13.4')!.text.length });
  });
  it('is cut into stretches that hold everything once and never two chapters', () => {
    const doc = book();
    expect(doc.chunks[0].from).toBe(0);
    doc.chunks.forEach((c, i) => {
      expect(c.from).toBe(i ? doc.chunks[i - 1].to : 0);
      expect(new Set(doc.units.slice(c.from, c.to).map((u) => u.chapter)).size).toBe(1);
    });
    expect(doc.chunks[doc.chunks.length - 1].to).toBe(doc.units.length);
    const parts = partsOf(doc);
    expect(parts[0].from).toBe(0);
    parts.slice(1).forEach((p, i) => expect(p.from).toBe(parts[i].to));
    expect(parts[parts.length - 1].to).toBe(doc.chunks.length);
  });
});

describe('find', () => {
  it('finds in all of the file, with the words around it and the chapter it is in', async () => {
    const hits = await all(book(), 'paragraph 3 OF the lamp');
    expect(hits.map((h) => h.label)).toEqual(['The lamp of part 1', 'The lamp of part 2']);
    expect(hits[0]).toMatchObject({ place: { in: 'block', block: '3.3' }, match: 'Paragraph 3 of The lamp' });
    expect(hits[0].after.startsWith(' of part 1. The water')).toBe(true);
    expect(await all(book(), 'paragraph 3 OF', true)).toEqual([]);
    expect(await all(book(), '   ')).toEqual([]);
  });
  it('finds in tables, in notes, in captions and across runs of another look', async () => {
    const doc = new FlowDoc(
      pages({
        chapters: [
          {
            id: 'a',
            title: '',
            blocks: [
              { as: 'text', id: '0', runs: [run('The old '), run('sil', { bold: true }), run('ver mine'), run('1', { note: 'n1' }), run(' closed.')] },
              table('1', [row('1.0', ['Silver', '12'])], { caption: [run('Silver by year')] })
            ]
          }
        ],
        notes: { n1: [text('n1.0', 'Silver was found in 1961.')] }
      }),
      'doc'
    );
    const hits = await all(doc, 'silver');
    expect(hits.map((h) => (h.place.in === 'block' ? h.place.block : ''))).toEqual(['0', '1', '1.0.0', 'n1.0']);
    expect(hits[0]).toMatchObject({ place: { offset: 8 }, before: 'The old ', after: ' mine closed.' });
  });
});

describe('what is marked', () => {
  const doc = book();
  const one = doc.leaf('3.2')!;
  const two = doc.leaf('3.3')!;
  const passage = doc.passage({ leaf: one, offset: 20 }, { leaf: two, offset: 11 })!;
  it('a passage over two paragraphs says its words, both ends and where it is', () => {
    expect(passage.text).toBe(`${one.text.slice(20)}\n\nParagraph 3`);
    expect(passage).toMatchObject({ from: { in: 'block', block: '3.2', offset: 20 }, to: { in: 'block', block: '3.3', offset: 11 }, label: 'The lamp of part 1', before: one.text.slice(0, 20) });
    expect(doc.passage({ leaf: one, offset: 5 }, { leaf: one, offset: 5 })).toBeNull();
  });
  it('is found again by its words when the place has moved, and the right one of many that are alike', () => {
    expect(doc.locate(passage).map((s) => [s.leaf.id, s.from, s.to])).toEqual([
      // The space the paragraph ends with is not part of the words.
      ['3.2', 20, one.text.trimEnd().length],
      ['3.3', 0, 11]
    ]);
    expect(doc.locate({ ...passage, from: { in: 'block', block: '12.1' } }).map((s) => s.leaf.id)).toEqual(['3.2', '3.3']);
    const again = doc.locate({ text: 'The water ran on.', from: { in: 'block', block: '5.1' }, before: 'Paragraph 4 of The well of part 2. ' });
    expect(again[0].leaf.id).toBe('12.4');
    expect(doc.locate({ text: 'These words are not in it.', from: { in: 'block', block: '3.1' } })).toEqual([]);
  });
  it('only the blocks whose marks changed are told', () => {
    const marks = new FlowMarks(doc);
    let told = 0;
    marks.listen('3.2', () => (told += 1));
    marks.listen('5.1', () => (told += 100));
    const mine = { id: 'm', as: 'highlight', hue: 4, noted: true, passage } as const;
    marks.set([mine]);
    expect(told).toBe(1);
    expect(marks.of('3.2')).toMatchObject([{ id: 'm', hue: 4, from: 20, sign: false }]);
    expect(marks.of('3.3')).toMatchObject([{ id: 'm', from: 0, to: 11, sign: true }]);
    marks.set([mine]);
    expect(told).toBe(1);
    marks.set([]);
    expect(told).toBe(2);
    expect(marks.of('3.2')).toEqual([]);
  });
  it('marks over each other are cut where one begins or ends', () => {
    const piece = (id: string, from: number, to: number) => ({ id, as: 'highlight' as const, hue: 3, from, to, sign: false });
    expect(cutAt([piece('a', 0, 6), piece('b', 4, 9)], 2, 12).map((p) => [p.from, p.to, p.on.map((o) => o.id).join('')])).toEqual([
      [2, 4, 'a'],
      [4, 6, 'ab'],
      [6, 9, 'b'],
      [9, 12, '']
    ]);
  });
});

describe('words for the assistant and for reading aloud', () => {
  it('gives the chapter from a place to its end, and where it goes on', () => {
    const doc = book();
    const { text: words, next } = doc.wordsFrom({ in: 'block', block: '3.3' });
    expect(words.startsWith('Paragraph 3 of The lamp of part 1.')).toBe(true);
    expect(words).toContain('Paragraph 4 of The lamp of part 1.');
    expect(words).not.toContain('The boat');
    expect(next).toEqual({ in: 'block', block: '4' });
    expect(doc.wordsFrom({ in: 'block', block: '13.4' }).next).toBeNull();
  });
  it('the numbers of a list are said, and its bullets are not', () => {
    const item = (id: string, words: string, mark: string): Block => ({ as: 'item', id, ordered: true, depth: 0, mark, runs: [run(words)] }) as Block;
    const doc = new FlowDoc(pages({ chapters: [{ id: 'a', title: '', blocks: [item('0', 'Dig', '1.'), item('1', 'Fill', '2.'), item('2', 'Rest', '\u2022')] }] }), 'doc');
    expect(doc.wordsFrom({ in: 'block', block: '0' }).text).toBe('1. Dig\n\n2. Fill\n\nRest');
    // An answer that quotes what it was given still finds it.
    expect(doc.locate({ text: '1. Dig\n\n2. Fill', from: { in: 'block', block: '0' } }).map((s) => s.leaf.id)).toEqual(['0', '1']);
  });
});

describe('tables', () => {
  it('a very long one is parted between rows no cell reaches across', () => {
    const rows = Array.from({ length: 200 }, (_, i) => row(`0.${i}`, [`Row ${i}`, `${i}`]));
    rows[38].cells[0].down = 5;
    const doc = new FlowDoc(pages({ chapters: [{ id: 'a', title: '', blocks: [table('0', rows)] }] }), 'doc');
    const parts = doc.units.map((u) => (u.as === 'rows' ? [u.from, u.to] : []));
    expect(parts[0]).toEqual([0, 43]);
    expect(parts[parts.length - 1][1]).toBe(200);
    expect(doc.spot({ in: 'block', block: '0.150.0' })!.unit).toBeGreaterThan(0);
  });
  it('columns made all alike give way when one of them holds sentences', () => {
    const remark = 'The bridge was closed for most of the day because the river stood over the road.';
    const rows = [row('0.0', ['Day', 'Level', 'Remark'], true), row('0.1', ['1', '2.4', remark])];
    const even = shapeOf(table('0', rows, { widths: [96, 96, 96] }), true);
    expect(even.shares![2]).toBeGreaterThan(2 * even.shares![0]);
    const said = shapeOf(table('0', rows, { widths: [50, 50, 300] }), false);
    expect(said.width).toBe(400);
    expect(said.shares![2]).toBeGreaterThan(0.6);
    expect(said.least).toBeLessThan(60);
  });
  it('no column is narrower than its longest word, and cells that reach down do not shift the others', () => {
    const rows = [row('0.0', ['North', 'a']), row('0.1', ['Unbelievable'])];
    rows[0].cells[0].down = 2;
    const shape = shapeOf(table('0', rows, { widths: [100, 10] }), true);
    expect(shape.columns).toBe(2);
    expect(shape.shares![1] * shape.least).toBeGreaterThan(12 * 0.5);
  });
});
