// @vitest-environment node
// A zip's names as folders and files: in the order a person looks for them, found by a part of the name.
import { describe, expect, it } from 'vitest';
import { openAtFirst, zipRows, zipTree } from './zipTree';

const day = new Date(2031, 3, 2).getTime();
const { root, hidden } = zipTree({
  leftOut: 0,
  files: [
    { path: 'trip/day 10.txt', size: 10, changed: day },
    { path: 'trip/day 2.txt', size: 300, changed: day + 1 },
    { path: 'trip/photos/harbour.jpg', size: 5_000 },
    { path: 'trip/photos/Café.jpg', size: 7_000, locked: true },
    { path: 'read me.txt', size: 5, changed: new Date(1980, 0, 1).getTime() },
    { path: '__MACOSX/trip/._day 2.txt', size: 1 },
    { path: 'trip/.DS_Store', size: 1 },
    { path: 'trip/invoice\u202Efdp.exe', size: 1 }
  ]
} as Parameters<typeof zipTree>[0]);
const every = openAtFirst(root);
const shown = (query = '', sort: 'name' | 'size' | 'changed' = 'name', open: ReadonlySet<string> = every) => zipRows(root, open, sort, query).rows.map((r) => `${'  '.repeat(r.depth)}${r.node.name}`);

describe('a zip as a tree', () => {
  it('puts folders first and numbers in their order, and leaves out what a computer keeps for itself', () => {
    expect(shown()).toEqual(['trip', '  photos', '    Café.jpg', '    harbour.jpg', '  day 2.txt', '  day 10.txt', '  invoicefdp.exe', 'read me.txt']);
    expect(hidden).toBe(2);
  });

  it('adds up what is in a folder', () => {
    const trip = root.children.find((c) => c.name === 'trip')!;
    expect(trip).toMatchObject({ size: 12_311, files: 5, changed: day + 1 });
    expect(root.files).toBe(6);
  });

  it('says no day when the zip has none to say', () => {
    expect(root.children.find((c) => c.name === 'read me.txt')!.changed).toBeUndefined();
  });

  it('sorts by size and by day', () => {
    expect(shown('', 'size').slice(0, 5)).toEqual(['trip', '  photos', '    Café.jpg', '    harbour.jpg', '  day 2.txt']);
    expect(shown('', 'changed')[1]).toBe('  day 2.txt');
  });

  it('finds by a part of the name, with the folders on the way', () => {
    expect(shown('cafe', 'name', new Set())).toEqual(['trip', '  photos', '    Café.jpg']);
    expect(zipRows(root, new Set(), 'name', 'day').found).toBe(2);
    expect(shown('nothing like it')).toEqual([]);
  });

  it('gives each row its place among its brothers', () => {
    const rows = zipRows(root, every, 'name').rows;
    expect(rows.filter((r) => r.depth === 1).map((r) => [r.index, r.of])).toEqual([[1, 4], [2, 4], [3, 4], [4, 4]]);
  });

  it('opens a small zip whole and a large one only as far as there is no choice', () => {
    const large = zipTree({ leftOut: 0, files: Array.from({ length: 200 }, (_, i) => ({ path: `box/${i % 5}/${i}.txt`, size: 1 })) } as Parameters<typeof zipTree>[0]).root;
    expect([...openAtFirst(large)]).toEqual(['box']);
    expect(every.size).toBe(2);
  });
});
