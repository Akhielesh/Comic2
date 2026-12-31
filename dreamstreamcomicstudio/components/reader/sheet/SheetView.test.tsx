// @vitest-environment jsdom
// Sheets and data files as they stand on the page: what a file holds is only ever words, nothing is asked of anybody, and
// keys, the menu of a column, marks, the table inside JSON and faults do what they say.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBook, relations, rowsOf } from '../../../packages/platform-read/src/sheets.testkit';
import type { OpenFile, ReaderAdapter, ReaderHandle, ReaderPlace, ReaderPosition } from '../../../services/reader/types';
import jsonAdapter from '../adapters/json';
import sheetAdapter from '../adapters/sheet';
import { fakeFile } from '../reader.testkit';

const blobOf = (bytes: Uint8Array): Blob => Object.assign(new Blob([bytes as BlobPart]), { arrayBuffer: async () => bytes.slice().buffer });
const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
const TYPE = { size: 0, face: 'serif', width: 'normal', spacing: 'normal' } as const;

let docs: (() => void)[] = [];
const show = async (bytes: Uint8Array, name: string, start?: ReaderPlace) => {
  const json = name.endsWith('.json');
  const file: OpenFile = fakeFile({ name, kind: json ? 'json' : 'sheet', format: name.endsWith('.csv') ? 'csv' : json ? 'txt' : 'xlsx', blob: blobOf(bytes) });
  const adapter = (json ? jsonAdapter : sheetAdapter) as ReaderAdapter<unknown>;
  const doc = await adapter.load(file, { signal: new AbortController().signal, progress: () => undefined });
  docs.push(() => adapter.dispose?.(doc));
  const told = { handle: null as ReaderHandle | null, at: null as ReaderPosition | null, onLink: vi.fn(), onMark: vi.fn(), onSelect: vi.fn() };
  const View = adapter.View;
  const out = render(<View file={file} doc={doc} {...(start ? { start } : {})} zoom={1} night={false} type={TYPE} onReady={(h) => (told.handle = h)} onMove={(at) => (told.at = at)} onSelect={told.onSelect} onMark={told.onMark} onLink={told.onLink} onZoom={() => undefined} onOpen={() => undefined} />);
  await act(async () => undefined);
  return { ...out, told, handle: () => told.handle as ReaderHandle };
};
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('A file asked for something.'))));
  URL.createObjectURL = vi.fn(() => 'blob:here/1');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  docs.forEach((end) => end());
  docs = [];
  vi.unstubAllGlobals();
});
const grid = (): HTMLElement => screen.getByRole('grid');
const key = (k: string, more = {}): boolean => fireEvent.keyDown(grid(), { key: k, ...more });

const FEES = makeBook({
  sheets: [
    { name: 'Fees', xml: `<sheetData>${rowsOf([['Item', 'Price', 'Page'], ['Bread &lt;img src=x onerror=alert(1)&gt;', 4, 'site'], ['Tea', 2, null], ['Jam', 6, null]])}</sheetData><hyperlinks><hyperlink ref="C2" r:id="l"/></hyperlinks>`, relations: [['l', 'hyperlink', 'https://example.org/bread', true]] },
    { name: 'Notes', xml: rowsOf([['Only a note']]) },
    { name: 'Old', state: 'hidden', xml: rowsOf([['gone']]) }
  ]
});

describe('a workbook on the page', () => {
  it('shows its words as words, and names the sheet and where it stands', async () => {
    const { container, told, handle } = await show(FEES, 'fees.xlsx');
    expect(grid()).toHaveAttribute('aria-label', expect.stringContaining('Fees'));
    expect(container.textContent).toContain('Bread <img src=x onerror=alert(1)>');
    expect(container.querySelector('img,script,iframe,a[href^="http"]')).toBeNull();
    expect(told.at?.label).toContain('Fees');
    expect(handle().capabilities).toMatchObject({ find: true, highlight: true, print: true, steps: { count: 2, one: 'sheet' } });
  });

  it('draws as much of a very long cell as can be seen, and joined cells that lie on each other once', async () => {
    const long = `Begin ${'x'.repeat(100_000)}`;
    const [plain, looks] = [rowsOf([[long, 1], [long, 2]]), Array.from({ length: 3000 }, (_, i) => `<mergeCell ref="C${(i % 3) + 1}:F40"/>`).join('')];
    const { container } = await show(makeBook({ sheets: [{ name: 'One', xml: `<sheetData>${plain}</sheetData><mergeCells>${looks}</mergeCells>` }] }), 'long.xlsx');
    const words = [...container.querySelectorAll('.sheet-row .sheet-words')].map((el) => el.textContent ?? '').filter((t) => t.startsWith('Begin'));
    expect(words).toHaveLength(2);
    expect(Math.max(...words.map((t) => t.length))).toBeLessThan(5000);
    // All of it is told where one cell is read in full.
    key('Home', { ctrlKey: true });
    await act(async () => undefined);
    expect(container.textContent).toContain(long);
    expect(container.querySelectorAll('.sheet-merged .sheet-cell').length).toBeLessThanOrEqual(3);
  });

  it('moves by keys, tells the value and marks a range that can be asked about', async () => {
    const { told, handle } = await show(FEES, 'fees.xlsx');
    grid().focus();
    key('ArrowDown');
    key('ArrowRight');
    expect(document.getElementById(grid().getAttribute('aria-activedescendant') ?? '')).toHaveAttribute('aria-label', expect.stringMatching(/\d/));
    key('Home', { ctrlKey: true });
    key('ArrowRight');
    key('ArrowDown');
    key('ArrowDown', { shiftKey: true });
    key('ArrowDown', { shiftKey: true });
    await act(async () => undefined);
    expect(told.onSelect).toHaveBeenCalled();
    const picked = handle().selection();
    expect(picked).toMatchObject({ text: '4\n2\n6', from: { in: 'cells', sheet: 'Fees', range: 'B2:B4' } });
    expect(picked?.context).toMatch(/Price.*sum 12/);
    expect(picked?.context).toContain('3 is "Tea"');
    expect(screen.getByText('Sum').parentElement?.textContent).toContain('12');
    // Escape lets the range go first, then is the reader's own.
    let took: boolean | undefined;
    act(() => void (took = handle().key?.('Escape', false)));
    expect(took).toBe(true);
    expect(handle().selection()).toBeNull();
    act(() => void (took = handle().key?.('Escape', false)));
    expect(took).toBe(false);
  });

  it('offers marked cells once: a press on a control beside them does not ask again', async () => {
    const { handle } = await show(FEES, 'fees.xlsx');
    act(() => handle().goTo({ in: 'cells', sheet: 'Fees', range: 'A2:B3' }));
    grid().focus();
    key('ArrowRight', { shiftKey: true });
    expect(handle().selection()).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole('tab', { name: 'Notes' }));
    expect(handle().selection()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Ask/ }));
    expect(handle().selection()).toMatchObject({ from: { range: 'A2:C3' } });
  });

  it('goes to a place on another sheet and draws marks there', async () => {
    const { container, handle, told } = await show(FEES, 'fees.xlsx');
    act(() => handle().goTo({ in: 'cells', sheet: 'Notes', range: 'A1' }));
    expect(container.textContent).toContain('Only a note');
    expect(told.at?.label).toContain('Notes');
    act(() => handle().setMarks([{ id: 'h1', as: 'highlight', hue: 2, passage: { text: 'Only a note', from: { in: 'cells', sheet: 'Notes', range: 'A1' }, label: 'Notes, A1' } }]));
    expect(container.querySelector('[data-mark="h1"]')).toHaveAttribute('data-hue', '2');
  });

  it('opens at a cell of a far column with that column in view, in a narrow pane too', async () => {
    const [width, height] = [vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(420), vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600)];
    const row = Array.from({ length: 9 }, (_, i) => `Column ${i + 1}`);
    const { container, handle } = await show(makeBook({ sheets: [{ name: 'Wide', xml: `<sheetData>${rowsOf([row, row])}</sheetData>` }] }), 'wide.xlsx', { in: 'cells', sheet: 'Wide', range: 'I2' });
    const scroller = container.querySelector('.sheet-scroll') as HTMLElement;
    expect(scroller.scrollLeft).toBeGreaterThan(200);
    const opened = scroller.scrollLeft;
    act(() => handle().goTo({ in: 'cells', sheet: 'Wide', range: 'I2' }));
    expect(scroller.scrollLeft).toBe(opened);
    width.mockRestore();
    height.mockRestore();
  });

  it('keeps the cell it was asked for in view when a line comes up under the sheet, until somebody looks elsewhere', async () => {
    let tall = 600;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(420);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => tall);
    const sizes: (() => void)[] = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(tell: () => void) { sizes.push(tell); }
      observe(): void {}
      disconnect(): void {}
    });
    const { container, handle } = await show(makeBook({ sheets: [{ name: 'Long', xml: `<sheetData>${rowsOf(Array.from({ length: 200 }, (_, i) => [`Row ${i + 1}`]))}</sheetData>` }] }), 'long.xlsx');
    act(() => handle().goTo({ in: 'cells', sheet: 'Long', range: 'A120' }));
    const scroller = container.querySelector('.sheet-scroll') as HTMLElement;
    const opened = scroller.scrollTop;
    const become = (height: number): void => {
      tall = height;
      act(() => sizes.forEach((tell) => tell()));
    };
    expect(opened).toBeGreaterThan(600);
    become(120);
    const after = scroller.scrollTop;
    expect(after).toBeGreaterThan(opened);
    become(600);
    fireEvent.wheel(scroller);
    scroller.scrollTop = 0;
    become(120);
    expect(scroller.scrollTop).toBe(0);
    vi.restoreAllMocks();
  });

  it('finds in every sheet, hidden ones last', async () => {
    const { handle } = await show(FEES, 'fees.xlsx');
    const hits: string[] = [];
    for await (const h of handle().find!('o', { signal: new AbortController().signal, matchCase: false })) hits.push(h.label);
    expect(hits.some((h) => h.includes('Notes'))).toBe(true);
    expect(hits.at(-1)).toContain('Old');
  });

  it('sorts by the menu of a column without touching the file', async () => {
    const { container } = await show(FEES, 'fees.xlsx');
    fireEvent.click(screen.getByRole('button', { name: 'Sort and filter column B' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Smallest first' }));
    await waitFor(() => expect([...container.querySelectorAll('.sheet-body .sheet-row')].map((r) => r.textContent).join('|')).toMatch(/Tea.*Bread.*Jam/));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect([...container.querySelectorAll('.sheet-body .sheet-row')].map((r) => r.textContent).join('|')).toMatch(/Bread.*Tea.*Jam/));
  });

  it('tells of a link and does not follow it', async () => {
    const { handle, told } = await show(FEES, 'fees.xlsx');
    act(() => handle().goTo({ in: 'cells', sheet: 'Fees', range: 'C2' }));
    grid().focus();
    key('Enter');
    expect(told.onLink).toHaveBeenCalledWith({ url: 'https://example.org/bread' });
  });

  it('draws a picture of the file from its own bytes', async () => {
    const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0]);
    const pic = (id: string, col: number): string => `<xdr:oneCellAnchor xmlns:xdr="x"><xdr:from><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="952500" cy="952500"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="p" descr="A loaf"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${id}"/></xdr:blipFill></xdr:pic></xdr:oneCellAnchor>`;
    await show(
      makeBook({
        sheets: [{ name: 'One', xml: `<sheetData>${rowsOf([['a'], ['b']])}</sheetData><drawing r:id="d"/>`, relations: [['d', 'drawing', '../drawings/drawing1.xml']] }],
        parts: [
          { name: 'xl/drawings/drawing1.xml', data: `<xdr:wsDr xmlns:xdr="x" xmlns:a="a" xmlns:r="r">${pic('p1', 1)}${pic('p2', 4)}</xdr:wsDr>` },
          { name: 'xl/drawings/_rels/drawing1.xml.rels', data: relations([['p1', 'image', '../media/a.png'], ['p2', 'image', '../media/b.png']]) },
          { name: 'xl/media/a.png', data: PNG },
          { name: 'xl/media/b.png', data: '<html><script>alert(1)</script></html>' }
        ]
      }),
      'pictures.xlsx'
    );
    await waitFor(() => expect(screen.getByRole('img', { name: 'A loaf' })).toHaveAttribute('src', 'blob:here/1'));
    await waitFor(() => expect(document.querySelector('.sheet-picture[data-missing]')).not.toBeNull());
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
  });
});

describe('a table in plain words', () => {
  it('says how it was read, and reads it another way', async () => {
    const { container } = await show(enc('a;b,c\n1;2,3\n4;5,6\n'), 'odd.csv');
    const how = screen.getByRole('button', { name: /semicolon|comma/i });
    fireEvent.click(how);
    const menu = await screen.findByRole('dialog').catch(() => document.body);
    fireEvent.click(within(menu).getByRole('radio', { name: /comma/i }));
    await waitFor(() => expect(container.textContent).toContain('a;b'));
  });
});

it('writes the short date of a workbook the way this device does, and gives it plainly to who is asked', async () => {
  const language = vi.spyOn(navigator, 'language', 'get').mockReturnValue('de-DE');
  const { container, handle } = await show(makeBook({ sheets: [{ name: 'Days', xml: '<row r="1"><c r="A1" s="2"><v>45750</v></c></row><row r="2"><c r="A2" s="2"><v>45751</v></c></row>' }] }), 'days.xlsx');
  language.mockRestore();
  expect(container.textContent).toContain('03.04.2025');
  expect(await handle().wordsAt({ in: 'cells', sheet: 'Days', range: 'A1' })).toContain('2025-04-03');
});

describe('what is asked about marked cells', () => {
  it('has the figures of the rows in view, not of those the file hides', async () => {
    const rows = Array.from({ length: 6 }, (_, i) => `<row r="${i + 2}"${i % 2 ? ' hidden="1"' : ''}><c r="A${i + 2}" t="inlineStr"><is><t>P${i}</t></is></c><c r="B${i + 2}"><v>${i + 1}</v></c></row>`).join('');
    const { handle } = await show(makeBook({ sheets: [{ name: 'Orders', xml: `${rowsOf([['who', 'n']])}${rows}` }] }), 'o.xlsx');
    grid().focus();
    key('Home', { ctrlKey: true });
    key('ArrowRight');
    key('ArrowDown');
    key('ArrowDown', { shiftKey: true });
    key('ArrowDown', { shiftKey: true });
    await act(async () => undefined);
    const passage = handle().selection();
    expect(passage?.text).toBe('1\n3\n5');
    expect(passage?.context).toContain('in these 3 rows');
    expect(passage?.context).toContain('sum 9');
    expect(passage?.context).toContain('2 rows between them are hidden in the file and left out here.');
  });
  it('is asked how the numbers are written when the file does not tell', async () => {
    const { handle } = await show(enc('tool,width\na,"4,601"\nb,"3,108"\n'), 'w.csv');
    expect(await screen.findByText('The numbers in column B can be read two ways, so they are not added up.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Choose' }));
    fireEvent.click(await screen.findByRole('radio', { name: '1.234,5' }));
    await waitFor(() => expect(screen.queryByText(/can be read two ways/)).toBeNull());
    expect(await handle().wordsAt({ in: 'cells', sheet: 'Table', range: 'A1' })).toContain('sum 7.709');
  });
});

describe('a data file on the page', () => {
  const TRIP = { title: 'Trip <b>one</b>', link: 'https://example.org/trip', days: [{ city: 'Porto', cost: 12 }, { city: 'Braga', cost: 7 }], deep: { a: { b: { c: 1 } } } };
  const row = (name: RegExp): HTMLElement => screen.getByRole('treeitem', { name });

  it('is a tree that folds, by hand and by keys', async () => {
    const { container, handle } = await show(enc(JSON.stringify(TRIP)), 'trip.json');
    expect(container.textContent).toContain('Trip <b>one</b>');
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getAllByRole('treeitem').length).toBeGreaterThan(8);
    fireEvent.click(screen.getByRole('button', { name: 'Close all' }));
    expect(screen.getAllByRole('treeitem')).toHaveLength(5);
    fireEvent.click(row(/days/));
    const tree = screen.getByRole('tree');
    tree.focus();
    fireEvent.keyDown(tree, { key: 'ArrowRight' });
    expect(row(/days/)).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(tree, { key: 'ArrowRight' });
    fireEvent.keyDown(tree, { key: 'Enter' });
    await waitFor(() => expect(handle().selection()).toMatchObject({ from: { in: 'path', path: 'days[0]' }, label: 'days[0]' }));
    expect(handle().selection()?.text).toContain('"city": "Porto"');
  });

  it('goes to an address deep inside, and finds', async () => {
    const { container, handle } = await show(enc(JSON.stringify(TRIP)), 'trip.json');
    fireEvent.click(screen.getByRole('button', { name: 'Close all' }));
    act(() => handle().goTo({ in: 'path', path: 'deep.a.b.c' }));
    expect(container.querySelector('[data-on]')?.textContent).toContain('c');
    const hits = [];
    for await (const h of handle().find!('braga', { signal: new AbortController().signal, matchCase: false })) hits.push(h.place);
    expect(hits).toEqual([{ in: 'path', path: 'days[1].city' }]);
  });

  it('shows a list of alike objects as a table and comes back', async () => {
    const { handle } = await show(enc(JSON.stringify(TRIP)), 'trip.json');
    fireEvent.click(screen.getByRole('radio', { name: 'Table' }));
    await screen.findByRole('grid');
    act(() => handle().goTo({ in: 'path', path: 'days[1].cost' }));
    grid().focus();
    key('Enter');
    await waitFor(() => expect(handle().selection()).toMatchObject({ text: '7', from: { in: 'path', path: 'days[1].cost' } }));
    act(() => handle().goTo({ in: 'path', path: 'title' }));
    expect(await screen.findByRole('tree')).toBeInTheDocument();
  });

  it('shows what is not JSON as text, with the line and what is wrong there', async () => {
    const { container } = await show(enc('{\n  "a": 1\n  "b": 2\n}'), 'broken.json');
    expect(screen.queryByRole('tree')).toBeNull();
    expect(container.textContent).toMatch(/not quite JSON.*Line 3/);
    expect(container.textContent).toContain('"b": 2');
    expect(screen.getByRole('button', { name: 'Go to it' })).toBeInTheDocument();
  });
});
