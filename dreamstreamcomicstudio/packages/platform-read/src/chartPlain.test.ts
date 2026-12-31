// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { fillNumbers, plainChart, seriesFormat, valueSays } from './chartPlain.js';
import { xmlTree, findNode, childrenOf, textOf, type XmlNode } from './xml.js';

const chart = (inside: string, more = ''): string => `<?xml version="1.0"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">${more}<c:chart><c:plotArea>${inside}</c:plotArea></c:chart></c:chartSpace>`;
const values = (code: string, ...numbers: number[]): string => `<c:val><c:numRef><c:f>S!A1</c:f><c:numCache><c:formatCode>${code}</c:formatCode><c:ptCount val="${numbers.length}"/>${numbers.map((n, i) => `<c:pt idx="${i}"><c:v>${n}</c:v></c:pt>`).join('')}</c:numCache></c:numRef></c:val>`;
const pts = (...names: (string | number)[]): string => names.map((n, i) => (n === '' ? '' : `<c:pt idx="${i}"><c:v>${n}</c:v></c:pt>`)).join('');
const namesIn = (xml: string): string[] => childrenOf(findNode(findNode(xmlTree(xml), 'cat'), 'strCache') as XmlNode, 'pt').map((p) => textOf(p));
/** As the renderer writes a number with the code it was handed. */
const drawn = (xml: string, tag: RegExp, value: number): string => {
  const code = tag.exec(xml)?.[1] ?? '';
  return value.toFixed(/^0\.(0+)/.exec(code)?.[1].length ?? 2);
};

describe('numbers', () => {
  it('are written as the file writes them, whatever the renderer knows of its format', () => {
    const codes: string[] = [];
    const xml = plainChart(chart(`<c:barChart><c:ser>${values('0.0', 6, 26.1)}<c:dLbls><c:numFmt formatCode="General&quot;%&quot;" sourceLinked="0"/><c:showVal val="1"/></c:dLbls></c:ser></c:barChart>`), codes);
    expect(codes).toEqual(['0.0', 'General"%"']);
    expect(fillNumbers(drawn(xml, /<c:numFmt formatCode="([^"]*)"/, 26.1), codes)).toBe('26.1%');
    expect(fillNumbers(drawn(xml, /<c:formatCode>([^<]*)/, 6), codes)).toBe('6.0');
  });
  it('on an axis follow the cells when they are linked to them', () => {
    const codes: string[] = [];
    const xml = plainChart(chart(`<c:barChart><c:ser>${values('&quot;$&quot;#,##0', 1200)}</c:ser></c:barChart><c:valAx><c:numFmt formatCode="General" sourceLinked="1"/></c:valAx>`), codes);
    expect(fillNumbers(`${drawn(xml, /<c:numFmt formatCode="([^"]*)"/, 1500)} and ${drawn(xml, /<c:numFmt formatCode="([^"]*)"/, -20)}`, codes)).toBe('$1,500 and -$20');
    expect(xml).toContain('sourceLinked="0"');
  });
  it('on an axis that says nothing follow the cells too', () => {
    const codes: string[] = [];
    const xml = plainChart(chart(`<c:lineChart><c:ser>${values('0.000', 0.002)}</c:ser></c:lineChart><c:valAx><c:axPos val="l"/></c:valAx>`), codes);
    expect(fillNumbers(drawn(xml, /<c:numFmt formatCode="([^"]*)"/, 0.004), codes)).toBe('0.004');
  });
  it('keep their own code when a slide has more of them than can be told apart', () => {
    const codes: string[] = [];
    const xml = plainChart(chart(Array.from({ length: 12 }, (_, i) => `<c:barChart><c:ser>${values(`0&quot;u${i}&quot;`, 1)}</c:ser></c:barChart>`).join('')), codes);
    expect(codes).toHaveLength(10);
    expect(xml).toContain('<c:formatCode>0"u11"</c:formatCode>'.replace(/"/g, '&quot;'));
  });
  it('of other texts are left alone', () => {
    expect(fillNumbers('3.14159 and 2.50', ['0.0'])).toBe('3.14159 and 2.50');
    expect(fillNumbers('1.00000000000', [])).toBe('1.00000000000');
  });
});

describe('names under a chart', () => {
  it('of two levels stand on two lines, the upper one once', () => {
    const cat = `<c:cat><c:multiLvlStrRef><c:multiLvlStrCache><c:ptCount val="4"/><c:lvl>${pts('Spring', 'Autumn', 'Spring', 'Autumn')}</c:lvl><c:lvl>${pts('2025', '', '2026')}</c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:cat>`;
    expect(namesIn(plainChart(chart(`<c:barChart><c:ser>${cat}${values('0', 1, 2, 3, 4)}</c:ser></c:barChart>`), []))).toEqual(['Spring\n2025', 'Autumn', 'Spring\n2026', 'Autumn']);
  });
  it('that are days are written as the axis says', () => {
    const cat = `<c:cat><c:numRef><c:numCache><c:formatCode>m/d/yy</c:formatCode><c:ptCount val="2"/>${pts(46023, 46054)}</c:numCache></c:numRef></c:cat>`;
    const xml = plainChart(chart(`<c:lineChart><c:ser>${cat}${values('0', 1, 2)}</c:ser></c:lineChart><c:dateAx><c:numFmt formatCode="mmm yyyy" sourceLinked="0"/></c:dateAx>`), []);
    expect(namesIn(xml)).toEqual(['Jan 2026', 'Feb 2026']);
  });
  it('that are words stay as they are, signs and all', () => {
    const cat = `<c:cat><c:strRef><c:strCache>${pts('Salt &amp; sand', 'R&lt;1')}</c:strCache></c:strRef></c:cat>`;
    expect(plainChart(chart(`<c:barChart><c:ser>${cat}</c:ser></c:barChart>`), [])).toContain(cat);
  });
  it('of points on a plane are numbers and stay numbers', () => {
    const xVal = `<c:xVal><c:numRef><c:numCache>${pts(1, 2)}</c:numCache></c:numRef></c:xVal>`;
    expect(plainChart(chart(`<c:scatterChart><c:ser>${xVal}</c:ser></c:scatterChart>`), [])).toContain(xVal);
  });
});

describe('labels', () => {
  const off = (idx: number): string => `<c:dLbl><c:idx val="${idx}"/><c:showVal val="0"/><c:showPercent val="0"/></c:dLbl>`;
  it('that are switched off one by one are off', () => {
    const pie = (labels: string): string => plainChart(chart(`<c:pieChart><c:ser>${values('0', 7, 5)}<c:dLbls>${labels}<c:showCatName val="1"/><c:showPercent val="1"/></c:dLbls></c:ser></c:pieChart>`), []);
    expect(pie(off(0) + off(1))).not.toMatch(/show\w+ val="1"/);
    expect(pie(off(0))).toMatch(/showPercent val="1"/);
  });
});

it('a chart with nothing to change is not touched', () => {
  const xml = chart('<c:barChart><c:ser><c:idx val="0"/></c:ser></c:barChart>');
  expect(plainChart(xml, [])).toBe(xml);
});

it('words about a chart carry its unit', () => {
  expect(seriesFormat({ code: 'General"%"', linked: false }, '0.0', null)).toBe('General"%"');
  expect(seriesFormat({ code: 'General', linked: true }, '0.0', null)).toBe('0.0');
  expect(seriesFormat(null, undefined, { code: '0" kg"', linked: false })).toBe('0" kg"');
  expect(valueSays({ values: [26.1, null], format: 'General"%"' }, 0)).toBe('26.1%');
  expect(valueSays({ values: [26.1, null] }, 1)).toBe('');
});
