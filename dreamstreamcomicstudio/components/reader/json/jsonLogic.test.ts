// @vitest-environment node
// The tree of a data file without a page: which rows are in sight, finding, and addresses in the tree and in its tables.
import { afterEach, describe, expect, it } from 'vitest';
import { nodeAt, pathOf, readJson, type JsonTape } from '../../../packages/platform-read/src/json';
import { readerClient } from '../../../services/reader/readerClient';
import type { FindHit, ReaderPlace } from '../../../services/reader/types';
import { findJson } from './findJson';
import { JsonDoc } from './jsonDoc';
import { closeUnder, glanceAt, layRows, openFirst, openTo, openUnder, pathOfRow, rowOf } from './jsonTree';

const TRIP = { title: 'Trip', days: [{ city: 'Porto', cost: 12.5, at: { floor: 2 } }, { city: 'Braga', cost: 7 }, { city: 'Faro', cost: 9 }], tags: ['sea', 'Porto wine'], empty: {} };
const tapeOf = (text: string, lines = false): JsonTape => {
  const { tape } = readJson(text, undefined, lines);
  if (!tape) throw new Error('no tape');
  return tape;
};
const TAPE = tapeOf(JSON.stringify(TRIP));
const node = (path: string): number => nodeAt(TAPE, path) ?? -1;

describe('the rows of the tree', () => {
  it('shows what is open, and gives each row its address', () => {
    const rows = layRows(TAPE, new Set([0, node('days'), node('days[1]')]));
    expect(Array.from({ length: rows.count }, (_, r) => pathOfRow(TAPE, rows, r))).toEqual(['', 'title', 'days', 'days[0]', 'days[1]', 'days[1].city', 'days[1].cost', 'days[2]', 'tags', 'empty']);
    expect([...rows.depth]).toEqual([0, 1, 1, 2, 2, 3, 3, 2, 1, 1]);
    expect(rowOf(rows, node('days[1].cost'))).toBe(6);
    expect(rowOf(rows, node('days[0].city'))).toBe(-1);
  });

  it('opens what fits on a page at first, and a long list not at all', () => {
    expect(openFirst(TAPE).has(node('days[0].at'))).toBe(true);
    const long = tapeOf(JSON.stringify({ list: Array.from({ length: 5000 }, (_, id) => ({ id })) }));
    expect(layRows(long, openFirst(long)).count).toBeLessThan(100);
  });

  it('opens all of a value and folds it again, within reason', () => {
    const open = new Set<number>();
    expect(openUnder(TAPE, 0, open)).toBe(true);
    expect(layRows(TAPE, open).count).toBe(TAPE.count);
    closeUnder(TAPE, node('days'), open);
    expect(open.has(node('days[0]'))).toBe(false);
    expect(openUnder(TAPE, 0, new Set(), 5)).toBe(false);
  });

  it('opens what lies around a value, and only then says that something changed', () => {
    const open = new Set([0]);
    expect(openTo(TAPE, node('days[0].at.floor'), open)).toBe(true);
    expect(openTo(TAPE, node('days[0].at.floor'), open)).toBe(false);
    expect(rowOf(layRows(TAPE, open), node('days[0].at.floor'))).toBeGreaterThan(0);
  });

  it('says a folded value in a few words', () => {
    expect(glanceAt(TAPE, node('days[0]'))).toBe('city: "Porto", cost: 12.5, at: {…}');
    expect(glanceAt(TAPE, node('days'))).toBe('{city: "Porto", cost: 12.5, at: {…}}, …');
    expect(glanceAt(tapeOf(JSON.stringify(Array.from({ length: 500 }, (_, i) => i))), 0).endsWith('…')).toBe(true);
  });
});

describe('finding in the tree', () => {
  const all = async (words: string, matchCase = false): Promise<FindHit[]> => {
    const out: FindHit[] = [];
    for await (const hit of findJson(TAPE, words, { signal: new AbortController().signal, matchCase })) out.push(hit);
    return out;
  };
  it('looks in names and values, once for each value', async () => {
    expect((await all('porto')).map((h) => h.place)).toEqual([{ in: 'path', path: 'days[0].city' }, { in: 'path', path: 'tags[1]' }]);
    expect((await all('city')).length).toBe(3);
    expect((await all('porto', true)).length).toBe(0);
    expect((await all('12.5')).map((h) => h.match)).toEqual(['12.5']);
    expect(await all('nothing like it')).toEqual([]);
  });
});

describe('a data file', () => {
  const docs: JsonDoc[] = [];
  const open = async (text: string, lines = false): Promise<JsonDoc> => {
    const doc = await JsonDoc.open(readerClient(new Blob([text])), 'trip.json', { lines, most: 100_000 }, { signal: new AbortController().signal, progress: () => undefined });
    docs.push(doc);
    return doc;
  };
  afterEach(() => docs.splice(0).forEach((d) => d.end()));

  it('offers a list of alike objects as a table, whose cells keep the addresses of the tree', async () => {
    const doc = await open(JSON.stringify(TRIP));
    const tape = doc.tape as JsonTape;
    expect([doc.isTable(nodeAt(tape, 'days') ?? -1), doc.isTable(nodeAt(tape, 'tags') ?? -1), doc.isTable(0)]).toEqual([true, false, false]);
    const table = await doc.table('days');
    const [sheet] = table.book.cells.sheets;
    const names = Array.from({ length: sheet.columns }, (_, c) => sheet.cell(0, c)?.shown);
    expect(names).toEqual(['city', 'cost', 'at.floor']);
    const cell = (row: number, column: number, rows = 1, columns = 1): ReaderPlace => doc.placeIn('days', sheet, { row, column, rows, columns });
    expect(cell(1, 2)).toEqual({ in: 'path', path: 'days[0].at.floor' });
    expect(cell(2, 0, 1, 3)).toEqual({ in: 'path', path: 'days[1]' });
    expect(cell(1, 1, 3, 1)).toEqual({ in: 'cells', sheet: '$days', range: 'B2:B4' });
    for (const place of [cell(1, 2), cell(3, 0), cell(1, 1, 3, 1)]) {
      const area = doc.areaIn('days', sheet, place);
      expect(area && doc.placeIn('days', sheet, area)).toEqual(place);
    }
    expect(doc.areaIn('days', sheet, { in: 'path', path: 'title' })).toBeNull();
    expect(pathOf(tape, 0)).toBe('');
  });

  it('gives the words and the place of the fault when it is not JSON', async () => {
    const doc = await open('{\n  "a": 1,\n  "b": 2,\n}');
    expect(doc.tape).toBeNull();
    expect(doc.faulty?.fault.line).toBeGreaterThanOrEqual(3);
    expect(doc.faulty?.file.doc.text).toContain('"b": 2');
  });

  it('is empty when there is nothing in it', async () => {
    await expect(open('  \n ')).rejects.toMatchObject({ trouble: 'empty' });
  });
});
