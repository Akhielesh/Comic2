// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps';
import type { SheetCells } from './cells';
import { findDelimiter, readRecords } from './csv';
import { readTable, readTables } from './readTables';

const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
const read = (t: string | Uint8Array, how = {}): { s: SheetCells; facts: ReturnType<typeof readTables>['facts'] } => {
  const { book, facts } = readTables(typeof t === 'string' ? enc(t) : t, READ_CAPS, how);
  return { s: book.sheets[0], facts };
};
const grid = (s: SheetCells): (string | undefined)[][] => Array.from({ length: s.rows }, (_, r) => Array.from({ length: s.columns }, (_c, c) => s.cell(r, c)?.shown));
const records = (t: string, d = ','): string[][] => {
  const out: string[][] = [];
  readRecords(t, d, 0, (f) => void out.push(f));
  return out;
};

describe('fields between marks', () => {
  it('keeps marks, line ends and quotes that stand in quotes', () => {
    expect(records('a,"b,1","two\nlines","say ""hi"""\r\nc,,\r\n')).toEqual([['a', 'b,1', 'two\nlines', 'say "hi"'], ['c', '', '']]);
    expect(records('a,b\rc,d')).toEqual([['a', 'b'], ['c', 'd']]);
  });

  it('reads on when a quote is never closed, or stands inside a word', () => {
    const out = records('a,"never closed\nb,c\nd,e');
    expect(out.length).toBeGreaterThan(1);
    expect(records('5" pipe,2\nx,3')).toEqual([['5" pipe', '2'], ['x', '3']]);
  });

  it.each([
    ['a,b,c\n1,2,3', ','],
    ['a;b;c\n1,5;2,5;3', ';'],
    ['a\tb\n1, 2\t3', '\t'],
    ['a|b|c\n1|2|3', '|'],
    ['one\ntwo, or so\nthree', ',']
  ])('finds the mark of %j', (text, mark) => expect(findDelimiter(text)).toBe(mark));
});

describe('a table in plain words', () => {
  it('knows numbers and days, and leaves the rest as it is written', () => {
    const { s } = read('name,count,day,code,when\nAnn,1200,2025-03-04,007,03/04/2025\nBob,3.5,2025-03-05,008,05/06/2025\n');
    expect(grid(s)[1]).toEqual(['Ann', '1200', '2025-03-04', '007', '03/04/2025']);
    expect([0, 1, 2, 3, 4].map((c) => s.cell(1, c)?.kind)).toEqual(['text', 'number', 'date', 'text', 'text']);
    expect(s.cell(2, 1)?.value).toBe(3.5);
  });

  it('reads a comma as the decimal sign where the file does', () => {
    const { s, facts } = read('Artikel;Preis\nBrot;1.234,50\nTee;0,99\n');
    expect([s.cell(1, 1)?.value, s.cell(1, 1)?.shown, facts.words?.delimiter]).toEqual([1234.5, '1.234,50', ';']);
  });

  it('knows a decimal comma from a comma between columns', () => {
    const rows = Array.from({ length: 30 }, (_, i) => `${i % 9},${i % 7};${i % 5},${(i * 7) % 100}`);
    expect(read(`Messung;Wert\n${rows.join('\n')}\n`)).toMatchObject({ s: { columns: 2 }, facts: { words: { delimiter: ';', decimal: ',' } } });
    expect(findDelimiter(`A;B;C\n${rows.map((r) => `${r};3,5`).join('\n')}`)).toBe(';');
    expect(findDelimiter(`x\ty\n${rows.map((r) => r.replace(';', '\t')).join('\n')}`)).toBe('\t');
    // Figures with commas between them, and a list in one of the fields.
    expect(findDelimiter('1,2,3\n4,5,6\n7,8,9')).toBe(',');
    expect(findDelimiter('id,tags,n\n1,a;b,4\n2,c;d,5\n3,e,6')).toBe(',');
    expect(read('a;b,c;d\n1;2,3;4\n').facts.words?.unsure).toBe(true);
  });

  const column = (text: string, how = {}): unknown[] => {
    const { s } = read(text, how);
    return Array.from({ length: s.rows - 1 }, (_, r) => s.cell(r + 1, s.columns - 1)?.value);
  };
  it('reads three digits after a sign by what the rest of the file shows', () => {
    // A semicolon stands between the columns where the comma is taken.
    expect(column('Stadt;Umsatz\nKiel;91.600\nUlm;47.800\n')).toEqual([91600, 47800]);
    expect(column('Probe;Masse kg\nP0;5,259\nP1;1,389\n')).toEqual([5.259, 1.389]);
    expect(column('x,mm\na,3.142\nb,2.718\n')).toEqual([3.142, 2.718]);
    // The column itself, then the others.
    expect(column('x,n\na,"1,389"\nb,950\n')).toEqual([1389, 950]);
    expect(column('x,n\na,"1,389"\nb,"0,950"\n')).toEqual([1.389, 0.95]);
    expect(column('p,n\n1.5,"1,389"\n2.25,"4,601"\n')).toEqual([1389, 4601]);
    expect(column('p\tn\n1,5\t1.389\n2,25\t4.601\n')).toEqual([1389, 4601]);
  });
  it('leaves them as words when nothing tells, until somebody says it', () => {
    const text = 'Tool,Width\nT0,"4,601"\nT1,"3,108"\nT2,"7,593"\n';
    expect(column(text)).toEqual(['4,601', '3,108', '7,593']);
    expect(read(text).facts.words).toMatchObject({ open: [1] });
    expect(column(text, { decimal: ',' })).toEqual([4.601, 3.108, 7.593]);
    expect(column(text, { decimal: '.' })).toEqual([4601, 3108, 7593]);
    expect(read(text, { decimal: '.' }).facts.words).toMatchObject({ decimal: '.' });
    expect(read(text, { decimal: '.' }).facts.words?.open).toBeUndefined();
  });
  it('takes a bracket and a minus at the end for less than nothing in a column of numbers, and only there', () => {
    expect(column('Entry,Amount\na,100.00\nb,(500.00)\nc,250.00-\nd,"$(1,200.50)"\n')).toEqual([100, -500, -250, -1200.5]);
    expect(column('Word,Note\na,see (12)\nb,(12)\nc,none\n')).toEqual(['see (12)', '(12)', 'none']);
  });
  it('knows how other languages part the thousands', () => {
    expect(column('v;n\na;1\u00a0234,50\nb;12\u202f000,00\n')).toEqual([1234.5, 12000]);
    expect(column("v;n\na;1'234.50\nb;12’000.00\n")).toEqual([1234.5, 12000]);
    expect(column('v,n\na,"12,34,567.00"\nb,"1,234.00"\n')).toEqual([1234567, 1234]);
  });
  it('keeps names that look like numbers', () => {
    expect(column('v,n\na,12E5\nb,555 123\nc,4000123412341234567\nd,007\n')).toEqual(['12E5', '555 123', '4000123412341234567', '007']);
    expect(column('v,n\na,1.2E3\nb,1E-02\n')).toEqual([1200, 0.01]);
  });

  it('finds the encoding, and reads it another way when asked', () => {
    const latin = Uint8Array.from([...enc('stadt;zahl\nK'), 0xf6, ...enc('ln;1\nD'), 0xfc, ...enc('ren;2\n')]);
    expect(read(latin).s.cell(1, 0)?.shown).toBe('Köln');
    const bom = Uint8Array.from([0xff, 0xfe, ...[...'a,b\n1,2'].flatMap((ch) => [ch.charCodeAt(0), 0])]);
    expect(grid(read(bom).s)).toEqual([['a', 'b'], ['1', '2']]);
    expect(read('a;b,c\n1;2,3', { delimiter: ',' }).s.cell(0, 0)?.shown).toBe('a;b');
  });

  it('keeps uneven rows and empty lines where they are', () => {
    const { s } = read('a,b\n1\n\n1,2,3,4\n');
    expect([s.rows, s.columns]).toEqual([4, 4]);
    expect(s.cell(3, 3)?.shown).toBe('4');
    expect(s.cell(2, 0)).toBeUndefined();
  });

  it('takes the mark from a first line that says it', () => {
    const { s, facts } = read('sep=;\na;b\n1;2\n');
    expect([facts.words?.delimiter, s.cell(0, 0)?.shown]).toEqual([';', 'a']);
  });

  it('stops at its limits and says so', () => {
    const { s } = { s: readTables(enc(Array.from({ length: 4000 }, (_, i) => `${i},x`).join('\n')), { ...READ_CAPS, cells: 1000 }).book.sheets[0] };
    expect(s.rows).toBeLessThan(520);
    expect(s.foot?.cut?.rows).toBeGreaterThan(3400);
  });
});

describe('a few rows of a table', () => {
  it('gives the names, the rows and how many there are', () => {
    const glance = readTable(enc(`city,people\n${Array.from({ length: 50 }, (_, i) => `Town ${i},${i * 10}`).join('\n')}\n`), 'towns.csv', { rows: 3 });
    expect(glance).toMatchObject({ name: 'towns.csv', head: ['city', 'people'], from: 2, rowCount: 51, columnCount: 2 });
    expect(glance.rows).toEqual([0, 1, 2].map((i) => [{ text: `Town ${i}`, value: `Town ${i}`, kind: 'text' }, { text: String(i * 10), value: i * 10, kind: 'number' }]));
  });

  it('says there are no names when the first row is data', () => {
    expect(readTable(enc('1,2\n3,4\n5,6\n'), 'n.csv')).toMatchObject({ head: null, from: 1, rowCount: 3 });
  });
});
