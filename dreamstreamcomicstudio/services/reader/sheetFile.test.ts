// @vitest-environment node
// Sheets outside of the reader: their words for the library and the assistant, and the first rows for the chat's cards.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBook, rowsOf } from '../../packages/platform-read/src/sheets.testkit';
import { dataTableOf, extractSheetText, previewTable } from './sheetFile';

const quiet = { signal: new AbortController().signal, progress: () => undefined };
const TOWNS = new Blob([`town,people,code\n${Array.from({ length: 60 }, (_, i) => `Town ${i},${i * 10},0${i}`).join('\n')}\n`]);
const BOOK = new Blob([makeBook({ sheets: [{ name: 'Fees', xml: rowsOf([['Item', 'Price'], ['Tea', 2]]) }, { name: 'Notes', xml: rowsOf([['Only a note']]) }] }) as BlobPart]);

beforeEach(() => vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('A file asked for something.')))));
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});

describe('sheets as words', () => {
  it('gives each sheet its place, and only the parts asked for', async () => {
    const all = await extractSheetText(BOOK, undefined as never, undefined, quiet.signal, quiet.progress);
    expect(all.sections.length).toBeGreaterThanOrEqual(2);
    expect(all.sections.every((s) => s.at?.startsWith('x:Fees!') || s.at?.startsWith('x:Notes!'))).toBe(true);
    expect(all.sections.map((s) => s.text).join('\n')).toContain('Only a note');
    const one = await extractSheetText(BOOK, undefined as never, { from: 1, to: 1 }, quiet.signal, quiet.progress);
    expect(one.sections).toEqual([all.sections[1]]);
  });
});

describe('the first rows', () => {
  it('go to the table card with numbers as numbers, codes as written, and how many there are in all', async () => {
    const glance = await previewTable(TOWNS, 'towns.csv', { rows: 5 });
    expect(glance).toMatchObject({ head: ['town', 'people', 'code'], rowCount: 61 });
    const table = dataTableOf(glance);
    expect(table.columns.map((c) => c.kind)).toEqual(['text', 'number', 'text']);
    expect(table.rows).toHaveLength(5);
    expect(table.rows[2]).toEqual(['Town 2', 20, '02']);
    expect(table.caption).toBe('The first 5 of 60 rows.');
  });

  it('name the sheet when there are several, and take the one asked for', async () => {
    const table = dataTableOf(await previewTable(BOOK, 'book.xlsx'));
    expect(table).toMatchObject({ title: 'book.xlsx', subtitle: 'Fees', rows: [['Tea', 2]] });
    expect(table.caption).toBeUndefined();
    expect((await previewTable(BOOK, 'book.xlsx', { sheet: 'Notes' })).sheet).toBe('Notes');
  });
});
