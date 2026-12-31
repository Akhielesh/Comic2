// @vitest-environment node
// What the sheet does without a page: where rows lie, what is marked, copied, sorted, filtered and found.
import { describe, expect, it } from 'vitest';
import type { SheetCells } from '../../../packages/platform-read/src/cells';
import { readTables } from '../../../packages/platform-read/src/readTables';
import { makeBook, NUMBERS, rowsOf } from '../../../packages/platform-read/src/sheets.testkit';
import type { FindHit } from '../../../services/reader/types';
import { Axis, MOST_PIXELS, Track } from './axis';
import { rowBoxes } from './cellBoxes';
import { findCells } from './findCells';
import { contrast, groundOf, inkOn, paint, toRgb, type Rgb } from './inks';
import { moveBy, selectAll } from './keys';
import { NO_CHOICES, SheetPage, type Layout, type SheetChoices } from './layout';
import { measureWith } from './measure';
import { valuesIn, type Filter } from './order';
import { copyOf, describe as say, figuresOf, fullValue, type Selection } from './selection';
import { cellWords, figureList, findTarget, sheetNotes } from './sheetWords';

const csv = (t: string): SheetCells => readTables(new TextEncoder().encode(t)).book.sheets[0];
const sheet = (xml: string, more = {}): SheetCells => readTables(makeBook({ sheets: [{ name: 'Fees', xml }], ...more })).book.sheets[0];
const lay = (s: SheetCells, choices: Partial<SheetChoices> = {}, isCsv = true, width = 1200): Layout => new SheetPage(s, isCsv, measureWith('sans-serif')).layout({ ...NO_CHOICES, ...choices }, { width, height: 700, zoom: 1, touch: false });
const at = (line: number, column: number, toLine = line, toColumn = column): Selection => ({ line, column, toLine, toColumn });
const TOWNS = csv('town,people,since\nPorto,200,2001-05-01\nBraga,50,1999-01-01\nAveiro,,2010-02-03\nFaro,1000,2005-07-08\nTotal,1250,\n');

describe('where rows and columns lie', () => {
  it('finds a place without the hidden ones', () => {
    const a = new Axis(5, (i) => (i === 1 || i === 2 ? 0 : 10));
    expect([a.total, a.at(0), a.at(9), a.at(10), a.at(25), a.at(99), a.at(-5)]).toEqual([30, 0, 0, 3, 4, 4, 0]);
    expect([a.next(0, 1), a.next(3, -1), a.next(4, 1), a.length(0, 3)]).toEqual([3, 0, null, 20]);
  });

  it('keeps a very long sheet within what a browser can scroll', () => {
    const t = new Track(40_000_000, 800);
    expect(t.canvas).toBe(MOST_PIXELS);
    expect(t.toSheet(MOST_PIXELS - 800)).toBeCloseTo(40_000_000 - 800, 0);
    expect(t.toSheet(t.toScroll(123_456))).toBeCloseTo(123_456, 3);
    expect(new Track(5000, 800).toSheet(77)).toBe(77);
  });
});

describe('a sheet laid out', () => {
  it('holds the heading of a table in plain words', () => {
    expect(lay(TOWNS).pinned).toEqual({ rows: 1, columns: 0 });
  });

  it('holds the column with the names on a phone, when the table is wider than it', () => {
    const wide = csv(`name,${Array.from({ length: 20 }, (_, i) => `m${i}`).join(',')}\n${['a', 'b', 'c'].map((n) => `${n},${Array.from({ length: 20 }, (_, i) => i * 1000).join(',')}`).join('\n')}\n`);
    expect(lay(wide, {}, true, 360).pinned.columns).toBe(1);
    expect(lay(wide, { held: 0 }, true, 360).pinned.columns).toBe(0);
    expect(lay(wide, {}, true, 1400).pinned.columns).toBe(0);
  });

  it('hides what the file hides until it is asked for', () => {
    const s = sheet('<cols><col min="2" max="2" hidden="1" width="9"/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2" hidden="1"><c r="A2"><v>3</v></c></row><row r="3"><c r="A3"><v>4</v></c></row></sheetData>');
    const l = lay(s, {}, false);
    expect([l.columns.size(1), l.rows.size(1), l.hidden]).toEqual([0, 0, { rows: 1, columns: 1 }]);
    const open = lay(s, { revealed: true }, false);
    expect(open.columns.size(1) && open.rows.size(1)).toBeTruthy();
    expect(sheetNotes(l, { left: [], broken: null, revealed: false }).map((n) => n.say)).toContain('The file hides 1 row and 1 column here.');
  });
});

describe('formulas the file holds no result for', () => {
  it('each keep to their own cell when they stand side by side, and run on over empty ones', () => {
    const cell = (at: string, words: string): string => `<c r="${at}"><f>${words}</f></c>`;
    const long = 'SUM(A1:A100)+SUM(B1:B100)+SUM(C1:C100)';
    const s = sheet(`<sheetData><row r="1">${cell('A1', long)}${cell('B1', long)}${cell('D1', long)}</row></sheetData>`);
    const layout = lay(s, { widths: new Map([[0, 60], [1, 60], [2, 60], [3, 60]]) }, false);
    const [a, b] = rowBoxes({ layout, night: false, measure: measureWith('sans-serif') }, 0, 0, 3);
    expect([a.unworked, a.text]).toEqual([true, `=${long}`]);
    expect(a.spill).toBeUndefined();
    // Over the empty third column, and no further than the fourth, which has a formula of its own.
    expect(b.spill && b.spill.start + b.spill.width).toBe(layout.columns.start(3));
  });
});

describe('sorting and filtering', () => {
  const towns = (l: Layout): string[] => Array.from({ length: l.rows.count }, (_, i) => TOWNS.cell(l.row(i), 0)?.shown ?? '');

  it('sorts the rows of data, leaves the heading and the total, and puts empty cells last', () => {
    expect(towns(lay(TOWNS, { order: { sort: { column: 1, down: false }, filters: new Map() } }))).toEqual(['town', 'Braga', 'Porto', 'Faro', 'Aveiro', 'Total']);
    expect(towns(lay(TOWNS, { order: { sort: { column: 1, down: true }, filters: new Map() } }))).toEqual(['town', 'Faro', 'Porto', 'Braga', 'Aveiro', 'Total']);
    expect(towns(lay(TOWNS, { order: { sort: { column: 0, down: false }, filters: new Map() } })).slice(1, 5)).toEqual(['Aveiro', 'Braga', 'Faro', 'Porto']);
    expect(towns(lay(TOWNS))).toEqual(['town', 'Porto', 'Braga', 'Aveiro', 'Faro', 'Total']);
  });

  it.each<[string, number, Filter, string[]]>([
    ['the values chosen', 0, { only: new Set(['Porto', 'Faro']) }, ['Porto', 'Faro']],
    ['the letters typed', 0, { has: 'AR' }, ['Faro']],
    ['a least number', 1, { from: 100 }, ['Porto', 'Faro']],
    ['the empty cells', 1, { only: new Set(['']) }, ['Aveiro']]
  ])('keeps only rows with %s', (_, column, filter, left) => {
    const l = lay(TOWNS, { order: { sort: null, filters: new Map([[column, filter]]) } });
    expect(towns(l).filter((t) => t !== 'town' && t !== 'Total')).toEqual(left);
    expect(l.kept).toEqual({ shown: left.length, all: 4 });
  });

  it('lists what a column holds, numbers by size', () => {
    expect(valuesIn(TOWNS, lay(TOWNS).shape.body, 1)?.map((v) => v.words)).toEqual(['50', '200', '1000', '']);
  });
});

describe('marked cells', () => {
  it('adds up numbers only, and says days from first to last', () => {
    const l = lay(TOWNS);
    expect(figureList(figuresOf(at(1, 1, 4, 1), l)).map((f) => [f.name, f.shown])).toEqual([['Sum', '1250'], ['Average', '416.67'], ['Smallest', '50'], ['Largest', '1000'], ['Count', '3']]);
    expect(figureList(figuresOf(at(1, 2, 4, 2), l)).map((f) => f.name)).toEqual(['Earliest', 'Latest', 'Count']);
    expect(figureList(figuresOf(at(1, 0, 2, 1), l)).map((f) => f.name)).toContain('Filled');
  });

  it('gives figures no shorter than the cells, adds up lengths of time, and leaves out empty results', () => {
    const styles = '<numFmts count="1"><numFmt numFmtId="170" formatCode="[h]:mm"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="9"/><xf numFmtId="1"/></cellXfs>';
    const l = lay(sheet([[1.25, 0.123, 1], [2, 0.124, 2]].map(([a, b, c], i) => `<row r="${i + 1}"><c r="A${i + 1}" s="1"><v>${a}</v></c><c r="B${i + 1}" s="2"><v>${b}</v></c><c r="C${i + 1}" s="3"><v>${c}</v></c><c r="D${i + 1}" t="str"><f>""</f><v></v></c></row>`).join(''), { styles }), {}, false);
    const of = (c: number) => figuresOf(at(0, c, 1, c), l);
    expect(of(0)).toMatchObject({ sum: '78:00', average: '39:00', least: '30:00', most: '48:00' });
    expect(of(1)).toMatchObject({ sum: '24.7%', average: '12.35%' });
    expect(of(2)).toMatchObject({ sum: '3', average: '1.5' });
    expect(of(3)).toMatchObject({ filled: 0, numbers: 0 });
    expect(fullValue(l.sheet, 0, 1)).toEqual({ value: '12.3%', shown: '12%' });
    expect(fullValue(l.sheet, 0, 0)).toEqual({ value: '30:00', shown: '30:00' });
    expect(fullValue(l.sheet, 0, 3)).toEqual({ value: '', shown: '', formula: '""' });
    const rate = lay(csv('d,rate\na,1.0847\nb,1.0866\n'));
    expect(figuresOf(at(1, 1, 2, 1), rate)).toMatchObject({ least: '1.0847', sum: '2.1713', average: '1.08565' });
  });
  it('gives a day so that it reads one way only, where it leaves the page', () => {
    const l = lay(sheet('<row r="1"><c r="A1" s="2"><v>45750</v></c><c r="B1"><v>1</v></c></row>'), {}, false);
    expect(copyOf(at(0, 0, 0, 1), l).text).toBe('4/3/2025\t1');
    expect(copyOf(at(0, 0, 0, 1), l, { plainDays: true }).text).toBe('2025-04-03\t1');
  });

  it('adds cents without losing any', () => {
    const s = csv(`n\n${Array.from({ length: 1000 }, () => '0.1').join('\n')}\n`);
    expect(figuresOf(at(1, 0, 1000, 0), lay(s)).raw.sum).toBe(100);
  });

  it('copies words with tabs, and a table with the numbers in it', () => {
    const { text, html, cells } = copyOf(at(0, 0, 1, 1), lay(TOWNS));
    expect([text, cells]).toEqual(['town\tpeople\nPorto\t200', 4]);
    expect(html).toContain('sdval="200"');
  });

  it('keeps cells with tabs, line ends and quotes in one piece, and markup as words', () => {
    const s = csv('a,b\n"two\nlines","<img src=x onerror=alert(1)>"\n');
    const { text, html } = copyOf(at(1, 0, 1, 1), lay(s));
    expect(text).toBe('"two\nlines"\t<img src=x onerror=alert(1)>');
    expect(html).toContain('&lt;img');
    expect(html).not.toContain('<img');
  });

  it('leaves out rows a filter hides, and says which rows they are', () => {
    const l = lay(TOWNS, { order: { sort: null, filters: new Map([[1, { from: 100 }]]) } });
    expect(copyOf(at(1, 0, 2, 0), l).text).toBe('Porto\nFaro');
    expect(say(at(1, 0, 2, 0), l)).toMatchObject({ words: 'rows 2 and 5 of A', apart: [1, 4] });
    expect(say(at(1, 0, 2, 1), lay(TOWNS))).toMatchObject({ range: 'A2:B3', words: 'A2 to B3', apart: null });
  });
});

describe('keys', () => {
  const l = lay(TOWNS);
  const go = (key: string, from: Selection, how: { shift?: boolean; mod?: boolean } = {}): number[] | null => {
    const to = moveBy({ key, shift: false, mod: false, ...how }, from, l, 3, false);
    return to && [to.line, to.column, to.toLine, to.toColumn];
  };
  it('moves by one, to the end of what is filled, and stretches', () => {
    expect(go('ArrowDown', at(0, 0))).toEqual([1, 0, 1, 0]);
    expect(go('ArrowDown', at(0, 1), { mod: true })).toEqual([2, 1, 2, 1]);
    expect(go('ArrowRight', at(1, 0), { shift: true })).toEqual([1, 0, 1, 1]);
    expect(go('End', at(1, 0), { mod: true })).toEqual([5, 2, 5, 2]);
    expect(go('ArrowUp', at(0, 0))).toEqual([0, 0, 0, 0]);
    expect(go('q', at(0, 0))).toBeNull();
  });
  it('marks the table first, then everything', () => {
    const table = selectAll(at(2, 1), l);
    expect(table).toMatchObject({ line: 0, column: 0 });
    expect(selectAll(table, l).whole).toBe('all');
  });
});

describe('finding', () => {
  const all = async (s: SheetCells, words: string, matchCase = false): Promise<FindHit[]> => {
    const out: FindHit[] = [];
    for await (const hit of findCells(s.book, words, { signal: new AbortController().signal, matchCase, sheets: s.book.sheets, label: (_, cell) => cell })) out.push(hit);
    return out;
  };
  it('finds what cells show, whatever the accents and the case', async () => {
    const s = csv('a,b\nÉté,1234\nete,5\n');
    expect((await all(s, 'ete')).map((h) => h.label)).toEqual(['A2', 'A3']);
    expect((await all(s, 'ete', true)).map((h) => h.label)).toEqual(['A3']);
    expect((await all(s, '23')).map((h) => [h.label, h.match])).toEqual([['B2', '23']]);
    expect(await all(s, '   ')).toEqual([]);
  });
  it('goes on in the rows that come while it looks', async () => {
    const s = csv('a\nx\n');
    const later = csv('a\nb\nx\n').parts[0];
    let waits = 0;
    const out: string[] = [];
    const more = (): Promise<void> | null => (waits++ ? null : Promise.resolve().then(() => void s.parts.push({ ...later, from: 10 })));
    for await (const hit of findCells(s.book, 'x', { signal: new AbortController().signal, sheets: [s], label: (_, cell) => cell, more })) out.push(hit.label);
    expect(out).toEqual(['A2', 'A13']);
  });
});

describe('words about cells', () => {
  it('leads to a cell, a range on another sheet, a name and a table', () => {
    const { book } = readTables(makeBook({ sheets: [{ name: 'Fees', xml: rowsOf([[1]]) }, { name: 'My notes', xml: rowsOf([[2]]) }], book: '<definedNames><definedName name="Rate">Fees!$A$1</definedName></definedNames>' }));
    const [here, notes] = book.sheets;
    const to = (w: string): [string, number, number] | null => {
      const t = findTarget(w, book.sheets, here);
      return t && [t.sheet.name, t.area.row, t.area.column];
    };
    expect([to('B4'), to("'My notes'!C2:D3"), to('rate'), to('My notes'), to('nowhere at all')]).toEqual([['Fees', 3, 1], [notes.name, 1, 2], ['Fees', 0, 0], [notes.name, 0, 0], null]);
  });
  it('says a cell with its column and what it holds', () => {
    expect(cellWords(lay(TOWNS), 1, 1)).toMatch(/B2.*people.*200|people.*B2.*200|200.*B2/);
  });
});

describe('the colours of a file', () => {
  const rgb = (hex: string): Rgb => toRgb(hex) ?? [0, 0, 0];
  it('keeps words readable on every fill, in the light and at night', () => {
    for (const night of [false, true])
      for (const fill of ['#ffffff', '#000000', '#ffff00', '#1f4e78', '#c6efce', '#ff0000', '#808080', '#7f7f00'])
        for (const ink of [undefined, '#ffffff', '#000000', '#9c0006', '#ffff00', '#808080']) {
          const p = paint(fill, ink, night);
          const ground = groundOf(rgb(fill), night);
          const wanted = ink ? inkOn(rgb(ink), ground) : null;
          if (wanted) expect(contrast(wanted, ground)).toBeGreaterThanOrEqual(4.4);
          expect(p).toBeTruthy();
        }
  });
  it('takes no colour that is none', () => {
    expect([toRgb('red'), toRgb('#12'), toRgb('url(x)')]).toEqual([null, null, null]);
    expect(sheet(rowsOf([[1]]), { styles: NUMBERS }).rows).toBe(1);
  });
});
