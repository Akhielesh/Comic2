// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps';
import { BookCells, type SheetPart } from './cells';
import type { Cell, Sheet } from './contract';
import { readTables } from './readTables';
import { makeBook, relations, rowsOf } from './sheets.testkit';
import { readXlsx, streamXlsx } from './xlsx';
import { makeZip } from './zip.testkit';

const at = (sheet: Sheet, row: number, column: number): Cell | undefined => sheet.cells.get(row - 1)?.get(column);
const one = (xml: string, more: Partial<Parameters<typeof makeBook>[0]> = {}): Sheet => readXlsx(makeBook({ sheets: [{ name: 'One', xml }], ...more })).sheets[0];

describe('the cells of a workbook', () => {
  it('writes each value the way its format says', () => {
    const s = one('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>1234.5</v></c><c r="C1" s="2"><v>45000</v></c><c r="D1" t="b"><v>1</v></c><c r="E1" t="e"><v>#DIV/0!</v></c><c r="F1" s="4"><v>0.125</v></c><c r="G1" s="5" t="inlineStr"><is><t>007</t></is></c></row>', { words: ['Bread &amp; rolls'] });
    expect([0, 1, 2, 3, 4, 5, 6].map((c) => [at(s, 1, c)?.kind, at(s, 1, c)?.shown])).toEqual([
      ['text', 'Bread & rolls'],
      ['number', '1,234.50 EUR'],
      ['date', '3/15/2023'],
      ['boolean', 'TRUE'],
      ['error', '#DIV/0!'],
      ['number', '13%'],
      ['text', '007']
    ]);
    expect(at(s, 1, 1)?.value).toBe(1234.5);
  });

  it('shows a formula and the result it was saved with, and never works one out', () => {
    const s = one('<row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*2</f><v>5</v></c><c r="C1"><f>SUM(A1:A9)</f></c></row><row r="2"><c r="B2"><f t="shared" ref="B2:B3" si="0">A2+$A$1</f><v>1</v></c></row><row r="3"><c r="B3"><f t="shared" si="0"/><v>2</v></c></row>');
    expect(at(s, 1, 1)).toMatchObject({ value: 5, formula: 'A1*2' });
    expect(at(s, 1, 2)).toMatchObject({ kind: 'empty', formula: 'SUM(A1:A9)' });
    expect(at(s, 3, 1)?.formula).toBe('A3+$A$1');
  });

  it('knows a result of no words from a formula that was never worked out', () => {
    const s = readXlsx(makeBook({ sheets: [{ name: 'A', xml: '<row r="1"><c r="A1" t="str"><f>IF(C1="","",C1*2)</f><v></v></c><c r="B1"><f>C1*2</f></c></row>' }] })).sheets[0];
    expect(s.cells.get(0)?.get(0)).toMatchObject({ kind: 'text', value: '', shown: '' });
    expect(s.cells.get(0)?.get(1)).toMatchObject({ kind: 'empty', value: null, formula: 'C1*2' });
  });
  it('keeps cells without an address in their order', () => {
    const s = one('<row><c><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c></row>');
    expect([at(s, 1, 0)?.value, at(s, 1, 1)?.value, at(s, 2, 0)?.value]).toEqual([1, 2, 3]);
  });

  it('keeps merges, held rows, widths, hidden rows and columns, and the direction', () => {
    const s = one('<sheetViews><sheetView rightToLeft="1" workbookViewId="0"><pane xSplit="1" ySplit="2" topLeftCell="B3" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="20" customWidth="1"/><col min="3" max="3" width="9" hidden="1"/></cols><sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2" hidden="1"><c r="A2"><v>2</v></c></row><row r="3" ht="30" customHeight="1"><c r="D3"><v>3</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells>');
    expect(s).toMatchObject({ direction: 'rtl', frozen: { rows: 2, columns: 1 }, merges: [{ row: 0, column: 0, rows: 1, columns: 2 }], rows: 3, columns: 4 });
    expect([...s.hiddenRows]).toEqual([1]);
    expect([...s.hiddenColumns]).toEqual([2]);
    expect(s.widths.get(0)).toBeGreaterThan(130);
    expect(s.heights.get(2)).toBe(40);
  });

  it('takes over how a cell looks', () => {
    const s = one('<row r="1"><c r="A1" s="3" t="inlineStr"><is><t>Head</t></is></c></row>');
    expect(s.looks[at(s, 1, 0)?.look ?? -1]).toMatchObject({ bold: true, fill: '#ddeeff', color: '#ff0000', align: 'center', wrap: true });
  });

  it('keeps words of several looks in one cell', () => {
    const s = one('<row r="1"><c r="A1" t="s"><v>0</v></c></row>', { words: ['<r><t xml:space="preserve">Pay </t></r><r><rPr><b/></rPr><t>now</t></r>'] });
    expect(at(s, 1, 0)?.shown).toBe('Pay now');
    expect(at(s, 1, 0)?.runs?.map((r) => [r.text, Boolean(r.bold)])).toEqual([['Pay ', false], ['now', true]]);
  });

  it('names the sheets, and says which are hidden', () => {
    const { sheets } = readXlsx(makeBook({ sheets: [{ name: 'Fees &amp; more', xml: '<row r="1"><c r="A1"><v>1</v></c></row>' }, { name: 'Notes', state: 'hidden', xml: '' }] }));
    expect(sheets.map((s) => [s.name, Boolean(s.hidden)])).toEqual([['Fees & more', false], ['Notes', true]]);
  });

  it('reads comments, and only links a person may follow', () => {
    const s = one('<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><v>3</v></c></row></sheetData><hyperlinks><hyperlink ref="A1" r:id="l1"/><hyperlink ref="B1" r:id="l2"/><hyperlink ref="C1" location="One!A1"/></hyperlinks>', {
      sheets: [{ name: 'One', xml: '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><v>2</v></c><c r="C1"><v>3</v></c></row></sheetData><hyperlinks><hyperlink ref="A1" r:id="l1"/><hyperlink ref="B1" r:id="l2"/><hyperlink ref="C1" location="One!A1"/></hyperlinks>', relations: [['l1', 'hyperlink', 'https://example.org/a', true], ['l2', 'hyperlink', 'javascript:alert(1)', true], ['c1', 'comments', '../comments1.xml']] }],
      parts: [{ name: 'xl/comments1.xml', data: '<comments><commentList><comment ref="A1"><text><t>Ask Ann first</t></text></comment></commentList></comments>' }]
    });
    expect(at(s, 1, 0)).toMatchObject({ link: 'https://example.org/a', comment: 'Ask Ann first' });
    expect(at(s, 1, 1)?.link).toBeUndefined();
    expect(at(s, 1, 2)?.to).toBeTruthy();
  });
});

describe('what lies on a sheet', () => {
  const chart = '<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Sales</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:tx><c:strRef><c:f>One!$B$1</c:f></c:strRef></c:tx><c:cat><c:strRef><c:f>One!$A$2:$A$3</c:f></c:strRef></c:cat><c:val><c:numRef><c:f>One!$B$2:$B$3</c:f></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>';
  const anchor = (inner: string): string => `<xdr:twoCellAnchor xmlns:xdr="x"><xdr:from><xdr:col>3</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>1</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:to><xdr:col>8</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>12</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>${inner}</xdr:twoCellAnchor>`;
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0]);
  const file = makeBook({
    sheets: [{ name: 'One', xml: `<sheetData>${rowsOf([['Month', 'Sales'], ['Jan', 4], ['Feb', 6]])}</sheetData><drawing r:id="d1"/>`, relations: [['d1', 'drawing', '../drawings/drawing1.xml']] }],
    parts: [
      { name: 'xl/drawings/drawing1.xml', data: `<xdr:wsDr xmlns:xdr="x" xmlns:a="a" xmlns:c="c" xmlns:r="r">${anchor('<xdr:graphicFrame><a:graphic><a:graphicData><c:chart r:id="c1"/></a:graphicData></a:graphic></xdr:graphicFrame>')}${anchor('<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Picture 1" descr="A loaf"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="p1"/></xdr:blipFill></xdr:pic>')}${anchor('<xdr:pic><xdr:blipFill><a:blip r:embed="p2"/></xdr:blipFill></xdr:pic>')}</xdr:wsDr>` },
      { name: 'xl/drawings/_rels/drawing1.xml.rels', data: relations([['c1', 'chart', '../charts/chart1.xml'], ['p1', 'image', '../media/image1.png'], ['p2', 'image', 'https://example.org/p.png', true]]) },
      { name: 'xl/charts/chart1.xml', data: chart },
      { name: 'xl/media/image1.png', data: PNG }
    ]
  });

  it('gives a chart its numbers from the cells', () => {
    const [s] = readXlsx(file).sheets;
    expect(s.charts).toMatchObject([{ as: 'column', title: 'Sales', labels: ['Jan', 'Feb'], series: [{ name: 'Sales', values: [4, 6] }], at: { row: 1, column: 3 }, to: { row: 12, column: 8 } }]);
  });

  it('says where a picture lies, and leaves out one from the web', async () => {
    const { book, facts } = readTables(file);
    expect(book.sheets[0].foot?.pictures).toEqual([{ part: 'xl/media/image1.png', at: { row: 1, column: 3, x: 10, y: 0 }, to: { row: 12, column: 8, x: 0, y: 0 }, alt: 'A loaf' }]);
    expect(facts.left).toEqual(['a picture from the web']);
    const { sheetPicture } = await import('./sheetPicture');
    expect(sheetPicture(file, READ_CAPS, 'xl/media/image1.png')?.mime).toBe('image/png');
    expect(sheetPicture(file, READ_CAPS, 'xl/workbook.xml')).toBeNull();
    expect(sheetPicture(file, READ_CAPS, 'xl/media/none.png')).toBeNull();
  });
});

describe('a workbook that is large, broken or not one', () => {
  const rows = rowsOf(Array.from({ length: 5000 }, (_, i) => [i, `Row ${i}`]));

  it('hands over the first rows before the last ones are read', () => {
    const parts: SheetPart[] = [];
    streamXlsx(makeBook({ sheets: [{ name: 'One', xml: rows }] }), READ_CAPS, (p) => parts.push(p));
    const kinds = parts.map((p) => p.what);
    expect(kinds.indexOf('rows')).toBeLessThan(kinds.lastIndexOf('rows'));
    expect(kinds.at(-1)).toBe('foot');
    const book = new BookCells();
    parts.forEach((p) => book.take(p));
    expect([book.sheets[0].rows, book.sheets[0].cell(4999, 1)?.shown]).toEqual([5000, 'Row 4999']);
  });

  it('stops at the limit of cells, and says how many rows are missing', () => {
    const [s] = readXlsx(makeBook({ sheets: [{ name: 'One', xml: rows }] }), { ...READ_CAPS, cells: 1000 }).sheets;
    expect(s.rows).toBeLessThan(600);
    expect(s.cut?.rows).toBeGreaterThan(4000);
  });

  it('shows the rows before a fault', () => {
    const whole = rowsOf([[1], [2]]);
    const [s] = readXlsx(makeBook({ sheets: [{ name: 'One', xml: `<sheetData>${whole}<row r="3"><c r="A3"><v>3</b></c></row></sheetData>` }] })).sheets;
    expect(at(s, 2, 0)?.value).toBe(2);
    expect(readTables(makeBook({ sheets: [{ name: 'One', xml: `<sheetData>${whole}<row r="3"><c r="A3"><v>3</b></c></row></sheetData>` }] })).book.sheets[0].foot?.broken).toBe(true);
  });

  it('refuses what is no workbook, and the old formats with a way on', () => {
    expect(() => readXlsx(makeZip([{ name: 'a.txt', data: 'a' }]))).toThrow(expect.objectContaining({ code: 'damaged' }));
    expect(() => readTables(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]))).toThrow(expect.objectContaining({ code: 'unsupported', message: expect.stringContaining('save it as .xlsx') }));
    expect(() => readTables(new Uint8Array(0))).toThrow(expect.objectContaining({ code: 'empty' }));
  });

  it('survives addresses that make no sense', () => {
    const s = one('<row r="1"><c r="ZZZZZZ1"><v>1</v></c><c r="A1"><v>2</v></c></row><row r="99999999999"><c><v>5</v></c></row><row r="-4"><c r="A-4"><v>6</v></c></row>');
    expect([s.rows, s.columns, at(s, 1, 0)?.value]).toEqual([1, 1, 2]);
  });

  it('finds cells that a program wrote out of order', () => {
    const s = one('<row r="1"><c r="C1"><f>1+2</f><v>3</v></c><c r="A1"><f>0+1</f><v>1</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="B2"><v>5</v></c><c r="A2"><v>4</v></c></row>');
    expect([0, 1, 2].map((c) => [at(s, 1, c)?.value, at(s, 1, c)?.formula])).toEqual([[1, '0+1'], [2, undefined], [3, '1+2']]);
    expect([at(s, 2, 0)?.value, at(s, 2, 1)?.value]).toEqual([4, 5]);
  });

  it('takes no document type and no entity of its own', () => {
    const evil = makeBook({ sheets: [{ name: 'One', xml: '<row r="1"><c r="A1" t="inlineStr"><is><t>&boom;</t></is></c></row>' }] });
    let shown: string | undefined;
    try {
      shown = readXlsx(evil).sheets[0].cells.get(0)?.get(0)?.shown;
    } catch (e) {
      expect(e).toMatchObject({ code: 'damaged' });
    }
    if (shown !== undefined) expect(shown).toContain('boom');
  });

  it('says that macros were left alone', () => {
    const { left } = readXlsx(makeBook({ sheets: [{ name: 'One', xml: rowsOf([[1]]) }], relations: [['v', 'vbaProject', 'vbaProject.bin']], parts: [{ name: 'xl/vbaProject.bin', data: 'x' }] }));
    expect(left).toContain('macros');
  });
});
