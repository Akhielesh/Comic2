// @vitest-environment node
// What a sheet is taken for (its heading, its body, its totals), how its rules colour it, and what the assistant is given.
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps';
import { areaName, areaOf, cellName, moveFormula, type SheetCells } from './cells';
import { attrIn, attrsIn, plainWords, quickXml } from './quickXml';
import { readTables } from './readTables';
import { chartFrom, refsOf, resolveChart } from './sheetCharts';
import { RulePainter } from './sheetRules';
import { columnFacts, shapeOf } from './sheetShape';
import { makeBook, NUMBERS, rowsOf } from './sheets.testkit';
import { cellsContext, sheetWords, tablesText } from './sheetText';
import { xmlTree } from './xml';

const csv = (t: string): SheetCells => readTables(new TextEncoder().encode(t)).book.sheets[0];
const sheet = (xml: string, more = {}): SheetCells => readTables(makeBook({ sheets: [{ name: 'Fees', xml }], ...more })).book.sheets[0];
const DAYS = `day,shop,cost\n${Array.from({ length: 400 }, (_, i) => `2025-01-${String((i % 28) + 1).padStart(2, '0')},${i % 3 ? 'North' : 'South'},${i + 0.5}`).join('\n')}\n`;

describe('addresses', () => {
  it('reads and writes them', () => {
    expect([cellName(0, 0), cellName(9, 27), areaName({ row: 3, column: 1, rows: 6, columns: 3 })]).toEqual(['A1', 'AB10', 'B4:D9']);
    expect(areaOf('$B$4:D9')).toEqual({ row: 3, column: 1, rows: 6, columns: 3 });
    expect(areaOf('D9:B4')).toEqual({ row: 3, column: 1, rows: 6, columns: 3 });
    expect([areaOf(''), areaOf('nothing'), areaOf('A0')]).toEqual([null, null, null]);
    expect(refsOf("'Year ''25'!$B$2:$B$5,Fees!C1")).toMatchObject([{ sheet: "Year '25" }, { sheet: 'Fees', area: { row: 0, column: 2 } }]);
  });

  it('moves a formula, but not what is held with a dollar or stands in quotes', () => {
    expect(moveFormula('A1+$A$1+B$2+$C3&"A1"', 1, 1)).toBe('B2+$A$1+C$2+$C4&"A1"');
    expect(moveFormula('LOG10(A1)', 1, 0)).toBe('LOG10(A2)');
  });
});

describe('the quick way through the XML of cells', () => {
  const events = (text: string, pieces = 1): string[] => {
    const out: string[] = [];
    const r = quickXml({ open: (n, a) => out.push(`<${n} ${a.trim()}`), close: (n) => out.push(`/${n}`), text: (t) => out.push(t) });
    const size = Math.ceil(text.length / pieces);
    for (let i = 0; i < text.length; i += size) r.write(text.slice(i, i + size));
    r.end();
    return out;
  };

  it('gives the same however the text is cut', () => {
    const text = '<?xml version="1.0"?><x:a k="1 > 0"><!-- <no> --><b/><c>one &amp; two</c><![CDATA[<raw>]]></x:a>';
    const words = (list: string[]): string => list.join('|').replace(/(?<=[^>/|])\|(?=[^</|])/g, '');
    for (const pieces of [2, 5, 17, text.length]) expect(words(events(text, pieces))).toBe(words(events(text)));
    expect(events(text)).toContain('/b');
  });

  it('refuses a document type and tags that do not close each other', () => {
    expect(() => events('<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>')).toThrow(expect.objectContaining({ code: 'unsafe' }));
    expect(() => events('<a><b></a></b>')).toThrow(expect.objectContaining({ code: 'damaged' }));
    expect(() => events('<a><b>')).toThrow(expect.objectContaining({ code: 'damaged' }));
    expect(() => events('<a>'.repeat(5000))).toThrow();
  });

  it('finds one attribute among names that look like it', () => {
    expect([attrIn(' rr="1" r="2" xr="3"', 'r'), attrIn(" t='s'", 't'), attrIn(' a="r=5"', 'r')]).toEqual(['2', 's', undefined]);
    expect(attrsIn(' a="1" x:b=\'&lt;\'')).toMatchObject({ a: '1', 'x:b': '<', b: '<' });
    expect(plainWords('&#65;&#x42;&amp;&nbsp;&#0;')).toBe('AB&&nbsp;');
  });
});

describe('what a sheet is taken for', () => {
  it('knows a heading, wherever the table begins', () => {
    expect(shapeOf(csv(DAYS), { csv: true })).toMatchObject({ head: 0, body: { row: 1, rows: 400, columns: 3 } });
    const s = sheet(rowsOf([['Budget of the shop', null, null], [null, null, null], ['Item', 'Jan', 'Feb'], ['Bread', 4, 5], ['Tea', 1, 2], ['Total', 5, 7]]));
    expect(shapeOf(s)).toMatchObject({ head: 2, body: { row: 3, rows: 2 }, total: 5 });
  });

  it('makes no heading out of data', () => {
    expect(shapeOf(csv('1,2\n3,4\n5,6\n'), { csv: true }).head).toBeNull();
  });

  it('says what each column holds', () => {
    const s = csv(DAYS);
    const { body, head } = shapeOf(s, { csv: true });
    const [day, shop, cost] = columnFacts(s, body, head);
    expect([day.kind, shop.kind, cost.kind]).toEqual(['days', 'words', 'numbers']);
    expect([day.name, shop.name, cost.name]).toEqual(['day', 'shop', 'cost']);
    expect(cost).toMatchObject({ filled: 400, sum: 80_000 });
  });
});

describe('the words of a sheet for the assistant', () => {
  it('repeats the heading over every part, with the real rows and places', () => {
    const { book } = readTables(new TextEncoder().encode(DAYS));
    const text = tablesText(book, READ_CAPS, { csv: true });
    expect(text.sections[0].text).toContain('401 rows and 3 columns');
    expect(text.sections[0].text).toMatch(/"cost": numbers from 0\.5 to 399\.5, sum 80,?000/);
    const parts = text.sections.slice(1);
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.text).toMatch(/Row\tday\tshop\tcost/);
    expect(parts.at(-1)?.text).toContain('401\t2025-01-08\tSouth\t399.5');
    expect(new Set(text.sections.map((p) => p.at)).size).toBe(text.sections.length);
    for (const p of parts) expect(p.at).toMatch(/^x:Table!A\d+:C\d+$/);
  });

  it('gives the figures of a whole column even where rows are left out', () => {
    const { book } = readTables(new TextEncoder().encode(DAYS));
    const text = tablesText(book, { textCharacters: 3000 }, { csv: true });
    const all = text.sections.map((p) => p.text).join('\n');
    expect(all.length).toBeLessThan(6000);
    expect(all).toMatch(/sum 80,?000/);
    expect(all).toMatch(/left out|not here|only the/i);
  });

  it('names formulas, notes and charts, and a hidden sheet', () => {
    const { book } = readTables(makeBook({ sheets: [{ name: 'A', xml: '<row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1*2</f><v>2</v></c></row>' }, { name: 'B', state: 'hidden', xml: rowsOf([['x', 1]]) }] }));
    const all = tablesText(book, READ_CAPS).sections.map((p) => p.text).join('\n');
    expect(all).toContain('A1*2');
    expect(all).toContain('Sheet "B" (hidden in the file)');
  });

  const words = (s: SheetCells, csvToo = false): string => tablesText(s.book, READ_CAPS, { csv: csvToo }).sections.map((p) => p.text).join('\n');
  it('adds up lengths of time, and gives a day as year, month and day', () => {
    const styles = '<numFmts count="1"><numFmt numFmtId="170" formatCode="[h]:mm"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="14"/><xf numFmtId="20"/></cellXfs>';
    const rows = [1.260416666666667, 0.75, 2].map((n, i) => `<row r="${i + 2}"><c r="A${i + 2}" t="inlineStr"><is><t>P${i}</t></is></c><c r="B${i + 2}" s="1"><v>${n}</v></c><c r="C${i + 2}" s="2"><v>${45750 + i}</v></c><c r="D${i + 2}" s="3"><v>${0.3125 + i / 24}</v></c></row>`).join('');
    const all = words(sheet(`${rowsOf([['Person', 'Worked', 'Paid on', 'Began']])}${rows}`, { styles }));
    expect(all).toContain('"Worked": lengths of time from 18:00 to 48:00, sum 96:15, average 32:05');
    expect(all).toContain('2\tP0\t30:15\t2025-04-03\t07:30');
    expect(all).toContain('"Began": times from 07:30 to 09:30, added up 25:30 if they are lengths of time');
    expect(all).not.toContain('1900-');
  });
  it('gives figures with the decimals the cells have, and percents as percents', () => {
    const all = words(csv('day,rate,share,n\na,1.0847,12.5%,1\nb,1.0866,13.1%,2\n'), true);
    expect(all).toContain('"rate": numbers from 1.0847 to 1.0866, sum 2.1713, average 1.08565');
    expect(all).toContain('"share": numbers from 12.5% to 13.1%, sum 25.6%, average 12.8%');
    expect(all).toContain('"n": numbers from 1 to 2, sum 3, average 1.5');
    // Cells that show less than they hold.
    const styles = '<numFmts count="1"><numFmt numFmtId="170" formatCode="&quot;$&quot;0"/></numFmts><cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="1"/><xf numFmtId="9"/><xf numFmtId="170"/></cellXfs>';
    const rounded = words(sheet(`${rowsOf([['a', 'b', 'c']])}${[1.4, 1.4, 1.4].map((n, i) => `<row r="${i + 2}"><c r="A${i + 2}" s="1"><v>${n}</v></c><c r="B${i + 2}" s="2"><v>${n / 100}</v></c><c r="C${i + 2}" s="3"><v>${n}</v></c></row>`).join('')}`, { styles }));
    expect(rounded).toContain('"a": numbers from 1.4 to 1.4, sum 4.2, average 1.4');
    expect(rounded).toContain('"b": numbers from 1.4% to 1.4%, sum 4.2%');
    expect(rounded).toContain('sum $4 (4.2)');
  });
  it('says how the numbers of a table in plain words were read, and which cells are not in a sum', () => {
    expect(words(csv('p;kg\na;1,5\nb;1.389,25\n'), true)).toContain('The comma is the decimal sign in this file');
    const open = words(csv('t,mm\na,"4,601"\nb,"3,108"\n'), true);
    expect(open).toMatch(/Nothing in the file tells whether the comma or the point parts the thousands in column B, .*without a sum/);
    expect(open).not.toMatch(/sum \d/);
    const rows = Array.from({ length: 20 }, (_, i) => `r${i},${i + 1}`).join('\n');
    expect(words(csv(`x,n\n${rows}\ny,about 5\nz,?\n`), true)).toContain('sum 210, average 10.5, 2 cells with words are not in the sum');
  });
  it('says which cells are crossed out', () => {
    const styles = NUMBERS.replace('<font><b/>', '<font><strike/><b/>');
    const cell = (at: string, s = 3): string => `<c r="${at}" s="${s}"><v>7</v></c>`;
    const all = words(sheet(`<row r="1">${cell('A1')}${cell('B1')}${cell('C1', 0)}${cell('D1')}</row><row r="2">${cell('A2', 0)}<c r="B2" s="3"/></row>`, { styles }));
    expect(all).toContain('Crossed out in the file, and counted in the figures here: A1:B1, D1.');
  });
  it('says what is hidden and what is joined', () => {
    const all = words(sheet('<cols><col min="2" max="3" hidden="1" width="9"/></cols><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>North</t></is></c><c r="B1"><v>2</v></c><c r="D1"><v>5</v></c></row><row r="2" hidden="1"><c r="D2"><v>3</v></c></row><row r="3" hidden="1"><c r="D3"><v>3</v></c></row><row r="4"><c r="D4"><v>4</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A1:A4"/></mergeCells>'));
    expect(all).toContain('Hidden in the file, and counted in the figures here: rows 2 to 3.');
    expect(all).toContain('Hidden in the file: columns B to C.');
    expect(all).toContain('- A1:A4 "North"');
  });

  it('does not call a column of formulas empty when the file holds no results for them', () => {
    const line = (r: number): string => `<row r="${r}"><c r="A${r}"><v>${r}</v></c><c r="B${r}"><f>A${r}*2</f></c>${r === 2 ? '<c r="C2"><v>7</v></c>' : `<c r="C${r}"><f>A${r}+1</f></c>`}</row>`;
    const s = sheet(`<sheetData><row r="1">${['Fee', 'Twice', 'More'].map((w, c) => `<c r="${'ABC'[c]}1" t="inlineStr"><is><t>${w}</t></is></c>`).join('')}</row>${[2, 3, 4].map(line).join('')}</sheetData>`);
    const words = cellsContext(s, { row: 1, column: 0, rows: 3, columns: 3 }, shapeOf(s, {}));
    expect(words).toContain('B "Twice": 3 formulas without a result in the file');
    expect(words).toMatch(/C "More": numbers from 7 to 7, .*2 formulas without a result in the file$/m);
    expect(words).not.toContain('empty');
  });

  it('gives a few cells their column, their row and what stands around them', () => {
    const s = csv('shop,cost\nNorth,4\nSouth,6\nWest,9\n');
    const words = cellsContext(s, { row: 2, column: 1, rows: 1, columns: 1 }, shapeOf(s, { csv: true }));
    expect(words).toContain('B is "cost"');
    expect(words).toContain('Beside it in row 3: shop: South');
    expect(cellsContext(s, { row: 1, column: 1, rows: 2, columns: 1 }, shapeOf(s, { csv: true }))).toContain('Rows: 2 is "North", 3 is "South"');
    expect(sheetWords(s, { csv: true, from: 2 })).toMatch(/South\t6/);
  });
});

describe('colours by rule', () => {
  const rule = (xml: string, values: (number | string)[]): SheetCells =>
    sheet(`<sheetData>${rowsOf(values.map((v) => [v]))}</sheetData><conditionalFormatting sqref="A1:A${values.length}">${xml}</conditionalFormatting>`, { styles: `${NUMBERS}<dxfs count="1"><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>` });

  it('colours a scale from the least to the largest', () => {
    const p = new RulePainter(rule('<cfRule type="colorScale" priority="1"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FF000000"/><color rgb="FFFFFFFF"/></colorScale></cfRule>', [0, 5, 10]));
    expect([0, 1, 2].map((r) => p.at(r, 0)?.fill)).toEqual(['#000000', '#808080', '#ffffff']);
  });

  it('draws bars as long as the numbers', () => {
    const p = new RulePainter(rule('<cfRule type="dataBar" priority="1"><dataBar><cfvo type="num" val="0"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar></cfRule>', [0, 5, 10]));
    const [none, half, full] = [0, 1, 2].map((r) => p.at(r, 0)?.bar);
    expect([none?.to ?? 0, half?.to, full?.to]).toEqual([0, 0.5, 1]);
  });

  it('marks numbers over a limit, and the ones that are there twice', () => {
    const over = new RulePainter(rule('<cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>4</formula></cfRule>', [3, 5]));
    expect([over.at(0, 0)?.look?.fill, over.at(1, 0)?.look?.fill]).toEqual([undefined, '#ffc7ce']);
    const twice = new RulePainter(rule('<cfRule type="duplicateValues" dxfId="0" priority="1"/>', ['a', 'b', 'a']));
    expect([0, 1, 2].map((r) => Boolean(twice.at(r, 0)?.look?.fill))).toEqual([true, false, true]);
  });

  it('works out no formula', () => {
    const p = new RulePainter(rule('<cfRule type="expression" dxfId="0" priority="1"><formula>A1&gt;1</formula></cfRule>', [3, 5]));
    expect(p.at(0, 0)).toBeFalsy();
  });
});

describe('a chart', () => {
  it('takes the numbers it was saved with, or those of the cells when it kept none', () => {
    const xml = (f: string, cache: string): string => `<chartSpace><chart><plotArea><lineChart><ser><val><numRef><f>${f}</f>${cache}</numRef></val></ser></lineChart></plotArea></chart></chartSpace>`;
    const s = sheet(rowsOf([[1], [2]]));
    const values = (f: string, cache = ''): unknown => {
      const from = chartFrom(xmlTree(xml(f, cache)), { row: 0, column: 0 });
      return from && resolveChart(s.book, from).series[0].values;
    };
    expect(values('Fees!$A$1:$A$2')).toEqual([1, 2]);
    expect(values('[1]Other!$A$1:$A$2', '<numCache><ptCount val="2"/><pt idx="0"><v>7</v></pt><pt idx="1"><v>8</v></pt></numCache>')).toEqual([7, 8]);
    expect(values('[1]Other!$A$1:$A$2')).toEqual([]);
  });
});
