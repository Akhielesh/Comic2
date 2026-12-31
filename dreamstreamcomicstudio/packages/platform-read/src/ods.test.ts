// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps';
import type { Cell, Sheet } from './contract';
import { plainFormula, readOds } from './ods';
import { readTables, tableFormat } from './readTables';
import { makeOds } from './sheets.testkit';
import { tablesText } from './sheetText';

const at = (sheet: Sheet, row: number, column: number): Cell | undefined => sheet.cells.get(row - 1)?.get(column);
const row = (cells: string, attrs = ''): string => `<table:table-row${attrs}>${cells}</table:table-row>`;
const words = (t: string, attrs = ''): string => `<table:table-cell office:value-type="string"${attrs}><text:p>${t}</text:p></table:table-cell>`;
const num = (v: number, t = String(v), attrs = ''): string => `<table:table-cell office:value-type="float" office:value="${v}"${attrs}><text:p>${t}</text:p></table:table-cell>`;
const table = (rows: string, name = 'One', attrs = ''): string => `<table:table table:name="${name}"${attrs}>${rows}</table:table>`;

describe('an OpenDocument sheet', () => {
  it('reads values as the file writes them, with their number beside them', () => {
    const [s] = readOds(makeOds(table(row(`${words('Bread &amp; rolls')}${num(1234.5, '1.234,50 €')}<table:table-cell office:value-type="date" office:date-value="2025-03-04"><text:p>04.03.25</text:p></table:table-cell><table:table-cell office:value-type="percentage" office:value="0.125"><text:p>12,5 %</text:p></table:table-cell><table:table-cell office:value-type="boolean" office:boolean-value="true"><text:p>WAHR</text:p></table:table-cell>`)))).sheets;
    expect([0, 1, 2, 3, 4].map((c) => [at(s, 1, c)?.kind, at(s, 1, c)?.shown])).toEqual([
      ['text', 'Bread & rolls'],
      ['number', '1.234,50 €'],
      ['date', '04.03.25'],
      ['number', '12,5 %'],
      ['boolean', 'WAHR']
    ]);
    expect(at(s, 1, 1)?.value).toBe(1234.5);
  });

  it('adds up lengths of time, and knows a result of no words', () => {
    const cell = (v: string, words: string, style: string): string => `<table:table-cell table:style-name="${style}" office:value-type="time" office:time-value="${v}"><text:p>${words}</text:p></table:table-cell>`;
    const styles = '<number:time-style style:name="N1" number:truncate-on-overflow="false"><number:hours/><number:text>:</number:text><number:minutes number:style="long"/></number:time-style><number:time-style style:name="N2"><number:hours/><number:text>:</number:text><number:minutes/></number:time-style><style:style style:name="ce1" style:family="table-cell" style:data-style-name="N1"/><style:style style:name="ce2" style:family="table-cell" style:data-style-name="N2"/>';
    const row = (a: string, b: string): string => `<table:table-row>${a}${b}</table:table-row>`;
    const bytes = makeOds(`<table:table table:name="T">${row(cell('PT30H15M00S', '30:15', 'ce1'), cell('PT07H30M00S', '07:30', 'ce2'))}${row(cell('PT18H00M00S', '18:00', 'ce1'), cell('PT09H00M00S', '09:00', 'ce2'))}<table:table-row><table:table-cell table:formula="of:=IF([.A1]=&quot;&quot;;&quot;&quot;;1)" office:value-type="string" office:string-value=""><text:p/></table:table-cell></table:table-row></table:table>`, { styles });
    const { book } = readTables(bytes);
    expect(book.sheets[0].cell(2, 0)).toMatchObject({ kind: 'text', value: '' });
    const [first] = tablesText(book, READ_CAPS).sections;
    expect(first.text).toContain('A: lengths of time from 18:00 to 30:15, sum 48:15, average 24:07');
    expect(first.text).toContain('B: times from 07:30 to 09:00');
  });

  it('counts repeated cells and rows, and does not write out a million empty ones', () => {
    const [s] = readOds(makeOds(table(`${row(`${num(1)}<table:table-cell table:number-columns-repeated="2"/>${num(2, '2', ' table:number-columns-repeated="2"')}<table:table-cell table:number-columns-repeated="16379"/>`)}${row(num(3), ' table:number-rows-repeated="3"')}${row('<table:table-cell table:number-columns-repeated="16384"/>', ' table:number-rows-repeated="1048572"')}`))).sheets;
    expect([s.rows, s.columns]).toEqual([4, 5]);
    expect([at(s, 1, 3)?.value, at(s, 1, 4)?.value, at(s, 4, 0)?.value]).toEqual([2, 2, 3]);
  });

  it('reads a formula into the form people know', () => {
    expect(plainFormula('of:=SUM([.A1:.B2];[$Fees.C3])*2')).toBe('SUM(A1:B2,Fees!C3)*2');
    const [s] = readOds(makeOds(table(row(num(6, '6', ' table:formula="of:=SUM([.B1:.C1])"'))))).sheets;
    expect(at(s, 1, 0)).toMatchObject({ value: 6, formula: 'SUM(B1:C1)' });
  });

  it('keeps merges, comments, links, hidden sheets and the held rows and columns', () => {
    const settings = '<office:document-settings xmlns:office="o" xmlns:config="c"><office:settings><config:config-item-set config:name="ooo:view-settings"><config:config-item-map-indexed config:name="Views"><config:config-item-map-entry><config:config-item config:name="ActiveTable">One</config:config-item><config:config-item-map-named config:name="Tables"><config:config-item-map-entry config:name="One"><config:config-item config:name="HorizontalSplitMode" config:type="short">2</config:config-item><config:config-item config:name="VerticalSplitMode" config:type="short">2</config:config-item><config:config-item config:name="HorizontalSplitPosition" config:type="int">1</config:config-item><config:config-item config:name="VerticalSplitPosition" config:type="int">2</config:config-item></config:config-item-map-entry></config:config-item-map-named></config:config-item-map-entry></config:config-item-map-indexed></config:config-item-set></office:settings></office:document-settings>';
    const styles = '<style:style style:name="gone" style:family="table"><style:table-properties table:display="false"/></style:style>';
    const { sheets } = readOds(makeOds(`${table(`${row('<table:table-cell office:value-type="string" table:number-columns-spanned="2" table:number-rows-spanned="1"><office:annotation><text:p>Ask Ann</text:p></office:annotation><text:p>Head</text:p></table:table-cell><table:covered-table-cell/>')}${row('<table:table-cell office:value-type="string"><text:p><text:a xlink:href="https://example.org/">site</text:a></text:p></table:table-cell><table:table-cell office:value-type="string"><text:p><text:a xlink:href="javascript:alert(1)">bad</text:a></text:p></table:table-cell>')}`)}${table(row(num(1)), 'Two', ' table:style-name="gone"')}`, { settings, styles }));
    expect(sheets[0]).toMatchObject({ merges: [{ row: 0, column: 0, rows: 1, columns: 2 }], frozen: { rows: 2, columns: 1 } });
    expect(at(sheets[0], 1, 0)?.comment).toBe('Ask Ann');
    expect(at(sheets[0], 2, 0)?.link).toBe('https://example.org/');
    expect(at(sheets[0], 2, 1)?.link).toBeUndefined();
    expect(sheets[1].hidden).toBe(true);
  });

  it('says where a picture lies', () => {
    const file = makeOds(table(row(`<table:table-cell><draw:frame svg:x="0.1in" svg:y="0.05in" svg:width="1in" svg:height="0.5in"><draw:image xlink:href="Pictures/a.png"/><svg:desc>A loaf</svg:desc></draw:frame></table:table-cell>${num(1)}<table:table-cell><draw:frame svg:width="1in" svg:height="0.5in"><draw:image xlink:href="https://example.org/a.png"/></draw:frame></table:table-cell>`)), { parts: [{ name: 'Pictures/a.png', data: 'x' }] });
    const { book, facts } = readTables(file);
    expect(book.sheets[0].foot?.pictures).toEqual([{ part: 'Pictures/a.png', at: { row: 0, column: 0, x: 10, y: 5 }, width: 96, height: 48, alt: 'A loaf' }]);
    expect(facts.left).toEqual(['a picture from the web']);
  });

  it('is told apart from a workbook by what is in it, and keeps to the limits', () => {
    const file = makeOds(table(Array.from({ length: 3000 }, (_, i) => row(num(i))).join('')));
    expect(tableFormat(file)).toBe('ods');
    const [s] = readOds(file, { ...READ_CAPS, cells: 500 }).sheets;
    expect(s.rows).toBeLessThan(520);
    expect(s.cut?.rows).toBeGreaterThan(2400);
  });

  it('shows what came before a fault, and refuses a file with nothing before it', () => {
    const { book } = readTables(makeOds(`<table:table table:name="One">${row(num(1))}${row(num(2))}<table:table-row></wrong>`));
    expect([book.sheets[0].cell(1, 0)?.value, book.sheets[0].foot?.broken]).toEqual([2, true]);
    expect(() => readOds(makeOds('</wrong>'))).toThrow(expect.objectContaining({ code: 'damaged' }));
  });
});
