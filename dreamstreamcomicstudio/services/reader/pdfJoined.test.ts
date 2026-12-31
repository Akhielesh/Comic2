// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { assetFromDisk as asset } from '../../tests/pdfMade';
import { joinedRight } from './pdfJoined';
import type { RawText } from './pdfLayout';
import { pdfToText } from './pdfText';

const item = (str: string, dir = 'rtl'): RawText => ({ str, dir, transform: [12, 0, 0, 12, 0, 0], width: 60, height: 12, fontName: 'f' });
const said = (items: RawText[], signs: string[]): string[] => joinedRight(items, signs).map((i) => ('str' in i ? i.str : ''));

describe('two Arabic letters that are drawn as one sign', () => {
  // As pdf.js gives them for a line drawn from left to right: "دولار، في" and "الإيجار".
  const items = [item('دوالر، في'), item('950', 'ltr'), item('اإليجار')];
  const signs = ['ي', 'ف', ' ', '،', 'ر', 'لا', 'و', 'د', '9', '5', '0', 'ر', 'ا', 'ج', 'ي', 'لإ', 'ا'];
  it('are read in the order they are spoken, and the article keeps its own', () => {
    expect(said(items, signs)).toEqual(['دولار، في', '950', 'الإيجار']);
    expect(said([item('الدار')], ['ر', 'ا', 'د', 'ل', 'ا'])).toEqual(['الدار']);
  });
  it('are left as they are when what was drawn says something else', () => {
    expect(said(items, signs.slice(1))).toEqual(['دوالر، في', '950', 'اإليجار']);
    expect(said(items, [])).toEqual(['دوالر، في', '950', 'اإليجار']);
  });
});

it('a page in Arabic is given as it is written', async () => {
  // One font whose signs are 1 to 5, drawn from left to right: r, la, w, d.
  const map = '/CIDInit /ProcSet findresource begin begincmap 1 begincodespacerange <0000><FFFF> endcodespacerange 4 beginbfchar <0001><0631> <0002><06440627> <0003><0648> <0004><062F> endbfchar endcmap';
  const draw = 'BT /F0 20 Tf 300 600 Td <0001000200030004> Tj ET';
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F0 5 0 R>>>>>>',
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`,
    '<</Type/Font/Subtype/Type0/BaseFont/Made/Encoding/Identity-H/DescendantFonts[6 0 R]/ToUnicode 7 0 R>>',
    '<</Type/Font/Subtype/CIDFontType2/BaseFont/Made/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 500/FontDescriptor 8 0 R>>',
    `<</Length ${map.length}>>stream\n${map}\nendstream`,
    '<</Type/FontDescriptor/FontName/Made/Flags 4/FontBBox[0 -200 1000 800]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>'
  ];
  let file = '%PDF-1.7\n';
  const at = objects.map((body, i) => {
    const from = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return from;
  });
  const table = file.length;
  file += `xref\n0 9\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 9/Root 1 0 R>>\nstartxref\n${table}\n%%EOF`;
  expect((await pdfToText(new Blob([file]), { asset })).sections[0].text).toBe('دولار');
});
