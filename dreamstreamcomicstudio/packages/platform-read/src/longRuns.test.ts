// @vitest-environment node
// One letter, a hundred thousand times over: what looks for a mark in the words of a file is done with it at once, and
// finds in ordinary words what it always found.
import { describe, expect, it } from 'vitest';
import { cleanAlt, typedItem } from './blocks';
import { CssSheet } from './cssLook';
import { detectFile } from './detect';
import { ListCounter, type ListLevel } from './listNumbers';
import { numberFormat } from './numberFormat';
import { plainFormula } from './ods';
import { attrsIn } from './quickXml';
import { refsOf } from './sheetCharts';

const enc = (t: string): Uint8Array => new TextEncoder().encode(t);
const quickly = <T>(work: () => T): T => {
  const from = performance.now();
  const out = work();
  expect(performance.now() - from).toBeLessThan(1500);
  return out;
};
const RUN = 150_000;

describe('the label of a line in a list', () => {
  const level = (text: string, format = 'decimal'): ListLevel => ({ start: 123, format, text });
  it('is what the levels say, and never more than stands beside a line', () => {
    expect(new ListCounter().next('a', 'a', 1, [level('%1.'), level('%1.%2)', 'lowerRoman')])).toBe('122.cxxiii)');
    expect(new ListCounter().next('a', 'a', 0, [level('Part %1 '.repeat(5000), 'cardinalText')])).toHaveLength(200);
  });
});

describe('what looks for a mark in the words of a file', () => {
  it('knows a drawing by its first words, however many remarks stand before them', () => {
    const kind = (words: string): string => detectFile(enc(words), 'page.html').exact;
    expect(quickly(() => kind(`<!---->${'<!---->'.repeat(120)}<html><svg >`))).toBe('html');
    expect(kind(`<!-- one --> <!-- two --><!DOCTYPE svg><svg xmlns="http://www.w3.org/2000/svg"/>`)).toBe('svg');
    expect(kind(`<?xml version="1.0"?>\n<!-- one\n--><svg xmlns="http://www.w3.org/2000/svg"/>`)).toBe('svg');
    expect(kind('<!-- one --><html><svg/></html>')).toBe('html');
  });

  it('knows an item typed by hand', () => {
    expect(quickly(() => typedItem(`1${'..0'.repeat(200)}x`))).toBeNull();
    expect(['1.\tOne', '(a)\tOne', '1.2.3\tOne', '2.10.)\tOne', 'iv)\t One', '\u2022\tOne'].map((t) => typedItem(t)?.mark)).toEqual(['1.', '(a)', '1.2.3', '2.10.)', 'iv)', '\u2022']);
    expect(['1\tOne', '1.2345\tOne', 'One.\tTwo', '1. One'].map(typedItem)).toEqual([null, null, null, null]);
  });

  it('reads names, places and formulas', () => {
    expect(quickly(() => Object.keys(attrsIn('a'.repeat(RUN))))).toEqual([]);
    expect({ ...attrsIn('r="A1" s = \'2\' x:t="a b=c"') }).toMatchObject({ r: 'A1', s: '2' });
    expect(quickly(() => refsOf('a'.repeat(RUN)))).toEqual([]);
    expect(quickly(() => refsOf(`${"'".repeat(RUN)}`))).toEqual([]);
    expect(refsOf("('My ''own'' sheet'!$B$2:$B$9,Fees!$A$1)").map((r) => r.sheet)).toEqual(["My 'own' sheet", 'Fees']);
    expect(quickly(() => plainFormula('['.repeat(RUN)))).toHaveLength(RUN);
    expect(plainFormula("of:=SUM([.B2:.B9];[$'Other one'.A1])")).toBe("SUM(B2:B9,'Other one'!A1)");
  });

  it('reads what a picture shows, a rule and a way to write numbers', () => {
    expect(quickly(() => cleanAlt(`a${' '.repeat(RUN)}b`))).toBe('a b');
    expect(cleanAlt('A ford.  Description automatically generated with low confidence')).toBe('A ford.');
    expect(quickly(() => new CssSheet().add(`p${' '.repeat(RUN)}q { color: red }`))).toBeUndefined();
    expect(quickly(() => numberFormat(`${' '.repeat(RUN)}x`))).toBeDefined();
    expect([' general ', '', '0.0'].map((code) => numberFormat(code).write(2.5).text)).toEqual(['2.5', '2.5', '2.5']);
  });
});
