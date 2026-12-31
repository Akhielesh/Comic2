import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { readRtf, rtfText } from './rtf.js';
import { allLines, lines, png } from './words.testkit.js';

const bytes = (text: string): Uint8Array => Uint8Array.from(text, (c) => c.charCodeAt(0));
const doc = (body: string, head = ''): Uint8Array => bytes(`{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\fswiss Arial;}{\\f1\\fmodern Courier New;}{\\f2\\fnil\\fcharset204 Arial;}{\\f3\\fnil\\fcharset128 MS Mincho;}{\\f4\\fnil\\fcharset2 Symbol;}}{\\colortbl;\\red192\\green0\\blue0;\\red255\\green255\\blue0;}${head}\\pard\\plain ${body}}`);
const read = (body: string, head = '') => readRtf(doc(body, head));
const said = (body: string, head = ''): string[] => allLines(read(body, head));

describe('rich text: words', () => {
  it('reads looks, groups and the signs that have a name', () => {
    expect(said('A {\\b bold} and \\i slanted\\i0  \\ul under\\ulnone  {\\super 2}\\cf1 red\\cf0  \\highlight2 pen\\highlight0  \\ldblquote x\\rdblquote\\~\\emdash  a\\_b\\-c\\line d\\tab e \\{\\}\\\\\\par')).toEqual([
      'p: A {bold|bold} and {italic|slanted} {underline|under} {shift=up|2}{color=#c00000|red} {mark=#ffff00|pen} “x”\u00a0— a\u2011bc\nd\te {}\\'
    ]);
  });
  it('knows letters by their code page, by their font and by their number, and skips the stand-in', () => {
    expect(said("caf\\'e9 {\\f2 \\'cf\\'f0\\'e8} {\\f3 \\'93\\'fa\\'96\\'7b} \\u8364? \\uc2\\u8594\\'2d\\'3e x \\uc1\\u-10179?\\u-8704? {\\f4 a}\\par")).toEqual(['p: café При 日本 € → x 😀 α']);
    expect(said('a \\u-99999999? b \\u99999999? c \\u128512? d\\par')).toEqual(['p: a \ufffd b \ufffd c 😀 d']);
  });
  it('leaves out what is hidden, deleted or not of the document, and counts what it should', () => {
    const pages = read('Seen{\\v hidden}{\\deleted\\revdttmdel5 gone}{\\revised\\revdttm6  added}{\\*\\annotation a comment}{\\header a page head}{\\*\\unknown\\foo what is this}.\\par', '{\\info{\\title A title}{\\author A. Field}{\\subject no}}{\\*\\generator x;}');
    expect(allLines(pages)).toEqual(['p: Seen added.']);
    expect([pages.title, pages.author, pages.left]).toEqual(['A title', 'A. Field', ['2 tracked changes, shown as accepted', '1 comment', 'page headers and footers']]);
  });
});

describe('rich text: paragraphs', () => {
  const styles = '{\\stylesheet{\\s0 Normal;}{\\s1\\outlinelevel0 heading 1;}{\\s2 heading 2;}{\\s3 Quote;}{\\s4 caption;}}';
  it('takes headings, quotes, places on the line and pages', () => {
    const pages = read('\\s1\\b One\\par\\pard\\plain\\qc Mid\\par\\pard\\s2 Two\\par\\pard\\s3 Said\\par\\pard\\li1440 In\\par\\page Next\\par\\pard\\rtlpar {\\f0\\u1605?}\\par', styles);
    expect(allLines(pages, true)).toEqual(['1 h1: One', '2 p center: Mid', '3 h2: Two', '4 quote: Said', '5 p in2: In', '6.p page', '6 p in2: Next', '7 p rtl: م']);
    expect(pages.outline.map((o) => `${o.depth} ${o.title} ${o.block}`)).toEqual(['0 One 1', '1 Two 3']);
  });
  it('reads lists that say their sign, and lists typed by hand', () => {
    expect(
      said("{\\listtext\\pard\\plain 1.\\tab}\\ls1\\ilvl0 one\\par{\\listtext a)\\tab}\\ilvl1 two\\par{\\listtext\\f4\\'b7\\tab}\\ilvl0 three\\par\\pard\\plain words\\par\\pard\\fi-360\\li360 1.\\tab a\\par\\pard\\fi-360\\li720 \\bullet\\tab b\\par\\pard\\fi-360\\li360 2.\\tab c\\par")
    ).toEqual(['1. one', '  a) two', '- three', 'p: words', '1. a', '  - b', '2. c']);
  });
  it('keeps the number of a line nobody has written on yet', () => {
    expect(said('{\\listtext 1.\\tab}\\ls1 one\\par{\\listtext 2.\\tab}\\ls1\\par{\\listtext 3.\\tab}\\ls1 three\\par\\pard\\plain\\par')).toEqual(['1. one', '2. ', '3. three']);
  });
  it('says what was ticked and chosen in a form', () => {
    const field = (kind: string, facts: string): string => `{\\field{\\*\\fldinst{ ${kind} {\\*\\formfield{${facts}}}}}{\\fldrslt }}`;
    const box = (facts: string): string => field('FORMCHECKBOX', `\\fftype1${facts}{\\*\\ffname Check}`);
    expect(said(`${box('\\ffres1\\ffdefres0')} a ${box('\\ffres25\\ffdefres1')} b ${box('\\ffres0\\ffdefres1')} c ${field('FORMDROPDOWN', '\\fftype2\\ffres1{\\*\\ffl Monthly}{\\*\\ffl Weekly}')} pay\\par`)).toEqual(['p: \u2611 a \u2611 b \u2610 c Weekly pay']);
  });
  it('reads links, places inside the file and notes', () => {
    const pages = read('{\\field{\\*\\fldinst{ HYPERLINK "https://example.org/a" }}{\\fldrslt{\\ul out}}} {\\field{\\*\\fldinst HYPERLINK \\\\l "there"}{\\fldrslt in}} {\\field{\\*\\fldinst HYPERLINK "javascript:x"}{\\fldrslt no}}.{\\super\\chftn}{\\footnote\\pard\\plain{\\super\\chftn} Said below.}\\par{\\*\\bkmkstart there}{\\*\\bkmkend there}Here\\par');
    expect(allLines(pages)).toEqual(['p: {link=https://example.org/a|out} {to=2|in} no.{shift=up note=f1|1}', 'p: Here']);
    expect(lines(pages.notes.f1, true)).toEqual(['f1.1 p: Said below.']);
  });
  it('reads code and an equation', () => {
    expect(said('An ordinary paragraph that comes before the code.\\par{\\f1 if x:}\\par{\\f1   go()}\\par And one after it, as long as that.\\par{\\mmath{\\*\\moMathPara{\\*\\moMath{\\mr x=}{\\mf{\\mfPr{\\mtype bar}}{\\mnum{\\mr 1}}{\\mden{\\mr 2}}}}}}\\par')).toEqual([
      'p: An ordinary paragraph that comes before the code.', 'code: if x:\\n  go()', 'p: And one after it, as long as that.', 'formula: x=1/2'
    ]);
  });
});

describe('rich text: tables and pictures', () => {
  it('joins cells across and down, by where they end', () => {
    expect(
      said('\\trowd\\trhdr\\cellx3000\\cellx4500\\pard\\intbl A\\cell B\\cell\\row\\trowd\\clvmgf\\cellx1500\\cellx3000\\clcbpat2\\cellx4500\\pard\\intbl tall\\cell 1\\cell 2\\cell\\row\\trowd\\clvmrg\\cellx1500\\cellx3000\\cellx4500\\pard\\intbl\\cell 3\\cell 4\\par more\\cell\\row\\pard after\\par')
    ).toEqual(['table 100,100,100', '  head [>2 A] [B]', '  row [v2 tall] [1] [#ffff00 2]', '  row [3] [4; more]', 'p: after']);
  });
  it('keeps a table in a table', () => {
    expect(
      said('\\trowd\\cellx3000\\cellx6000\\pard\\intbl a\\cell\\pard\\intbl\\itap2 x\\nestcell y\\nestcell{\\*\\nesttableprops\\trowd\\cellx1000\\cellx2000\\nestrow}{\\nonesttables\\par}\\pard\\intbl\\cell\\row\\pard end\\par')
    ).toEqual(['table 200,200', '  row [a] [table 67,67;   row [x] [y]]', 'p: end']);
  });
  it('takes a picture once, whichever way its bytes are written', () => {
    const hex = [...png(30, 20)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const raw = String.fromCharCode(...png(8, 8));
    const pages = read(`Look {\\*\\shppict{\\pict\\pngblip\\picwgoal450\\pichgoal300 ${hex}}}{\\nonshppict{\\pict\\wmetafile8 0102}} here\\par{\\pict\\pngblip\\bin${raw.length} ${raw}}\\par{\\pict\\wmetafile8\\picwgoal100\\pichgoal100 0102}\\par`);
    expect(allLines(pages)).toEqual(['p: Look  here', 'picture picture-1 30x20', 'picture picture-2 8x8', 'missing: A Windows drawing']);
  });
});

describe('rich text: broken and hostile files', () => {
  it('reads what is there when a file stops in the middle, and refuses what is not rich text', () => {
    expect(allLines(readRtf(bytes('{\\rtf1 Half a{\\b file')))).toEqual(['p: Half a{bold|file}']);
    expect(() => readRtf(bytes('hello'))).toThrow(expect.objectContaining({ code: 'damaged' }));
    expect(() => readRtf(bytes('{\\rtf1 }'))).toThrow(expect.objectContaining({ code: 'empty' }));
    expect(() => readRtf(bytes(`{\\rtf1 ${'{'.repeat(5000)}`))).toThrow(expect.objectContaining({ code: 'unsafe' }));
    expect(() => readRtf(doc('x\\par '.repeat(100)), { ...READ_CAPS, blocks: 50 })).toThrow(expect.objectContaining({ code: 'too-large' }));
  });
  it('finds headings made by hand, as simple editors leave them, and a title over real ones', () => {
    const long = 'An ordinary sentence of some length that ends the way sentences do.\\par ';
    const line = (words: string, size: number, more = '') => `{${more}\\b\\fs${size} ${words}\\par}`;
    const heads = (body: string) => said(body).filter((l) => /^h\d/.test(l));
    const plain = read(`${line('The river', 40)}${long}${long}${line('First walk', 30)}${long}${long}${long}${line('Second walk', 30)}${long}${long}${long}`);
    expect(allLines(plain).filter((l) => /^h\d/.test(l))).toEqual(['h1: The river', 'h2: First walk', 'h2: Second walk']);
    expect(plain.outline.map((o) => [o.title, o.depth])).toEqual([['The river', 0], ['First walk', 1], ['Second walk', 1]]);
    const titled = read(`${line('The river project', 36, '\\pard\\qc')}\\pard ${long}${line('Summary', 36, '\\outlinelevel0')}\\pard ${long}${long}`);
    expect(allLines(titled)[0]).toBe('h1 center: The river project');
    expect(titled.title).toBe('The river project');
    expect(titled.outline.map((o) => o.title)).toEqual(['Summary']);
    // Bold words that end like a sentence, or a file all in one large size, are no headings.
    expect(heads(`{\\b Mind the step.\\par}${long}${long}`)).toEqual([]);
    expect(heads(`{\\fs40 Large\\par ${long}${long}}`)).toEqual([]);
  });
  it('gives the same ids every time and its words with places', () => {
    const file = doc('One\\par Two\\par');
    expect(readRtf(file)).toEqual(readRtf(file));
    expect(rtfText(file).sections).toEqual([{ index: 0, label: 'Part 1', at: 'b:1', text: 'One\n\nTwo' }]);
  });
});
