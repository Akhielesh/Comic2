import { describe, expect, it } from 'vitest';
import { docxText, readDocx } from './docx.js';
import { READ_CAPS } from './caps.js';
import { allLines, docx, drawing, level, lines, list, p, png, r, runsSay, style } from './words.testkit.js';
import { makeZip } from './zip.testkit.js';

const read = (parts: Parameters<typeof docx>[0]) => readDocx(docx(parts));
const said = (parts: Parameters<typeof docx>[0], ids = false): string[] => allLines(read(parts), ids);

const HEADS = [style('Normal', 'Normal', '', 'w:default="1"'), style('H1', 'heading 1', '<w:basedOn w:val="Normal"/><w:rPr><w:b/><w:color w:val="2F5496"/></w:rPr>'), style('H2', 'heading 2', '<w:basedOn w:val="H1"/>'), style('T', 'Title')].join('');

describe('a Word file: words and their looks', () => {
  it('keeps what the writer marked and nothing the style set for everybody', () => {
    expect(
      said({
        body: p(r('Plain ') + r('bold', '<w:b/>') + r(' and ') + r('both', '<w:b/><w:i/>') + r(' under', '<w:u w:val="single"/>') + r('2', '<w:vertAlign w:val="superscript"/>') + r(' red', '<w:color w:val="C00000"/>') + r(' black', '<w:color w:val="000000"/>') + r(' pen', '<w:highlight w:val="yellow"/>') + r('x = 1', '<w:rFonts w:ascii="Consolas"/>'))
      })
    ).toEqual(['p: Plain {bold|bold} and {bold italic|both}{underline| under}{shift=up|2}{color=#c00000| red} black{mark=#ffff00| pen}{code|x = 1}']);
  });

  it('goes up the chain of styles, and bold in bold is plain again', () => {
    const styles = [
      style('Base', 'Base', '<w:rPr><w:i/></w:rPr>'),
      style('Loud', 'Loud', '<w:basedOn w:val="Base"/><w:rPr><w:b/></w:rPr>'),
      '<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style>',
      // A circle: must not hang.
      style('A', 'A', '<w:basedOn w:val="B"/>'),
      style('B', 'B', '<w:basedOn w:val="A"/>')
    ].join('');
    expect(
      said({ styles, body: p(r('loud ') + r('quiet', '<w:rStyle w:val="Strong"/>') + r(' said', '<w:b w:val="0"/><w:i w:val="0"/>'), '<w:pStyle w:val="Loud"/>') + p(r('round'), '<w:pStyle w:val="A"/>') })
    ).toEqual(['p: {bold italic|loud }{italic|quiet} said', 'p: round']);
  });

  it('takes headings from their level or their name, the title apart', () => {
    const pages = read({
      styles: HEADS + style('Mine', 'Chapter head', '<w:pPr><w:outlineLvl w:val="0"/></w:pPr>') + style('Kop', 'heading 3'),
      body: p('The book', '<w:pStyle w:val="T"/>') + p('One', '<w:pStyle w:val="H1"/>') + p('Under one', '<w:pStyle w:val="H2"/>') + p('Two', '<w:pStyle w:val="Mine"/>') + p('Deep', '<w:pStyle w:val="Kop"/>') + p('By hand', '<w:outlineLvl w:val="1"/>')
    });
    expect(allLines(pages)).toEqual(['h1: The book', 'h1: One', 'h2: Under one', 'h1: Two', 'h3: Deep', 'h2: By hand']);
    expect(pages.title).toBe('The book');
    expect(pages.outline.map((o) => `${o.depth} ${o.title} ${o.block}`)).toEqual(['0 One 2', '1 Under one 3', '0 Two 4', '1 Deep 5', '1 By hand 6']);
  });

  it('gives a heading that comes back the name of what it stands under', () => {
    const chapter = (n: string): string => p(n, '<w:pStyle w:val="H1"/>') + p('Words.') + p('Summary', '<w:pStyle w:val="H2"/>') + p(`About ${n}.`);
    const read = docxText(docx({ styles: HEADS, body: chapter('Rivers') + chapter('Deserts') + p('Rules', '<w:pStyle w:val="H2"/>') + p('One.') }));
    expect(read.sections.map((s) => s.label)).toEqual(['Rivers', 'Summary (Rivers)', 'Deserts', 'Summary (Deserts)', 'Rules']);
    expect(read.outline.map((o) => o.title)).toEqual(['Rivers', 'Summary', 'Deserts', 'Summary', 'Rules']);
  });

  it('finds headings made by hand, only where there are no real ones', () => {
    const long = 'An ordinary sentence of some length that ends the way sentences do.';
    const body = p(r('First part', '<w:b/>')) + p(long) + p(long) + p(r('Second part', '<w:b/>')) + p(long) + p(long) + p(long);
    expect(said({ body }).filter((l) => l.startsWith('h'))).toEqual(['h1: First part', 'h1: Second part']);
    expect(said({ styles: HEADS, body: p('Real', '<w:pStyle w:val="H1"/>') + body }).filter((l) => l.startsWith('h'))).toEqual(['h1: Real']);
  });

  it('says tabs, line ends, hidden words, capitals and signs of picture fonts right', () => {
    expect(
      said({ body: p('<w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t><w:noBreakHyphen/><w:t>d</w:t><w:softHyphen/><w:sym w:font="Wingdings" w:char="F0FC"/><w:sym w:font="Wingdings" w:char="FFFFF0FC"/></w:r>' + r('secret', '<w:vanish/>') + r('loud', '<w:caps/>') + r('\uf061', '<w:rFonts w:ascii="Symbol"/>')) })
    ).toEqual(['p: a\tb\nc\u2011d✓✓LOUDα']);
  });
});

describe('a Word file: lists', () => {
  const numbering = (levels: string, nums = '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>'): string => `<w:abstractNum w:abstractNumId="0">${levels}</w:abstractNum>${nums}`;
  const three = level(0, 'decimal', '%1.') + level(1, 'lowerLetter', '%2)') + level(2, 'lowerRoman', '%1.%2.%3');

  it('counts as Word counts', () => {
    expect(
      said({
        numbering: numbering(three),
        body: [p('a', list(1)), p('b', list(1, 1)), p('c', list(1, 1)), p('d', list(1, 2)), p('between'), p('e', list(1)), p('f', list(1, 1)), p('', list(1, 1)), p('g', list(1, 1))].join('')
      })
    ).toEqual(['1. a', '  a) b', '  b) c', '    1.b.i d', 'p: between', '2. e', '  a) f', '  b) ', '  c) g']);
  });

  it('gives an empty line of a list its number, but not one that nobody sees', () => {
    const cell = (inside: string, props = ''): string => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}${inside}</w:tc>`;
    const rows = ['one', 'two'].map((t) => `<w:tr>${cell(p('', list(1)))}${cell(p(t))}</w:tr>`).join('');
    const body = `${p('', `${list(1)}<w:rPr><w:vanish/></w:rPr>`)}<w:tbl>${rows}<w:tr>${cell(p('', list(1)), '<w:vMerge w:val="restart"/>')}${cell(p('three'))}</w:tr><w:tr>${cell(p('', list(1)), '<w:vMerge/>')}${cell(p('three too'))}</w:tr></w:tbl>${p('last', list(1))}`;
    expect(said({ numbering: numbering(three), body })).toEqual(['table', '  row [1. ] [p: one]', '  row [2. ] [p: two]', '  row [v2 3. ] [p: three]', '  row [p: three too]', '4. last'].map((l) => l.replace(/p: /g, '')));
  });

  it('starts over where it is told to, and shares a count where it is not', () => {
    const nums =
      '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>';
    expect(said({ numbering: numbering(three, nums), body: p('a', list(1)) + p('b', list(1)) + p('c', list(2)) + p('d', list(3)) + p('e', list(3)) })).toEqual(['1. a', '2. b', '3. c', '1. d', '2. e']);
  });

  it('numbers headings through their style and writes every level of a legal number in figures', () => {
    const levels =
      `<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:pStyle w:val="H1"/><w:lvlText w:val="%1"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pStyle w:val="H2"/><w:isLgl/><w:lvlText w:val="%1.%2"/></w:lvl>`;
    const styles = style('H1', 'heading 1', '<w:pPr><w:numPr><w:numId w:val="1"/></w:numPr></w:pPr>') + style('H2', 'heading 2', '<w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr>');
    const pages = read({ styles, numbering: numbering(levels), body: ['H1', 'H1', 'H2', 'H2'].map((s, i) => p(`Part ${i}`, `<w:pStyle w:val="${s}"/>`)).join('') });
    expect(allLines(pages)).toEqual(['h1: I Part 0', 'h1: II Part 1', 'h2: 2.1 Part 2', 'h2: 2.2 Part 3']);
    expect(pages.outline[2].title).toBe('2.1 Part 2');
  });

  it('keeps a box to tick as the sign and any other bullet as a bullet; numId 0 is no list', () => {
    const levels = `<w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="\uf0b7"/><w:rPr><w:rFonts w:ascii="Symbol"/></w:rPr></w:lvl>`;
    expect(said({ numbering: numbering(levels), body: p('dot', list(1)) + p('\u2610 to do', list(1)) + p('not', list(0)) })).toEqual(['- dot', '\u2610 to do', 'p: not']);
  });
});

describe('a Word file: tables', () => {
  const cell = (text: string, props = ''): string => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}${text.startsWith('<') ? text : p(text)}</w:tc>`;
  const grid = '<w:tblGrid><w:gridCol w:w="1500"/><w:gridCol w:w="1500"/><w:gridCol w:w="3000"/></w:tblGrid>';

  it('joins cells across and down, with fills, widths and a head', () => {
    const body = `<w:tbl>${grid}<w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('A', '<w:gridSpan w:val="2"/>')}${cell('B', '<w:shd w:fill="DDEEFF"/>')}</w:tr><w:tr>${cell('tall', '<w:vMerge w:val="restart"/>')}${cell('1')}${cell('2')}</w:tr><w:tr>${cell('', '<w:vMerge/>')}${cell('3')}${cell('4')}</w:tr></w:tbl>${p('after')}`;
    expect(said({ body })).toEqual(['table 100,100,200', '  head [>2 A] [#ddeeff B]', '  row [v2 tall] [1] [2]', '  row [3] [4]', 'p: after']);
  });

  it('gives the assistant every value under its own heading, and says what reaches down', () => {
    const body = `<w:tbl>${grid}<w:tr>${cell('Region')}${cell('Sales', '<w:gridSpan w:val="2"/>')}${cell('Staff')}</w:tr><w:tr>${cell('North', '<w:vMerge w:val="restart"/>')}${cell('10')}${cell('20')}${cell('3', '<w:vMerge w:val="restart"/>')}</w:tr><w:tr>${cell('', '<w:vMerge/>')}${cell('11')}${cell('21')}${cell('', '<w:vMerge/>')}</w:tr></w:tbl>`;
    expect(docxText(docx({ body })).sections[0].text).toBe('Region | Sales |  | Staff\nNorth | 10 | 20 | 3\n(as above) | 11 | 21 | (as above)');
  });

  it('keeps a table in a table, a caption with it, and leaves out rows that were deleted', () => {
    const inner = `<w:tbl><w:tr>${cell('x')}${cell('y')}</w:tr></w:tbl><w:p/>`;
    const body = `${p('Table 1: Numbers')}<w:tbl><w:tr>${cell('a')}${cell(inner)}</w:tr><w:tr><w:trPr><w:del w:id="1" w:author="A" w:date="d"/></w:trPr>${cell('gone')}${cell('gone')}</w:tr><w:tr>${cell('b')}${cell('c')}</w:tr></w:tbl>`;
    const pages = read({ body });
    expect(allLines(pages)).toEqual(['table / Table 1: Numbers', '  row [a] [table;   row [x] [y]]', '  row [b] [c]']);
    expect(pages.left).toEqual(['1 tracked change, shown as accepted']);
  });
});

describe('a Word file: what is put into it', () => {
  it('shows tracked changes as the final text, across paragraphs too, and counts them and the comments', () => {
    const pages = read({
      body:
        p(r('We ') + '<w:del w:id="1" w:author="A" w:date="1"><w:r><w:delText>might </w:delText></w:r></w:del><w:ins w:id="2" w:author="A" w:date="2">' + r('will ') + '</w:ins>' + r('go.') + '<w:r><w:commentReference w:id="0"/></w:r>') +
        p('First half,', '<w:rPr><w:del w:id="3" w:author="B" w:date="3"/></w:rPr>') + p(' second half.')
    });
    expect(allLines(pages, true)).toEqual(['1 p: We will go.', '2 p: First half, second half.']);
    expect(pages.left).toEqual(['3 tracked changes, shown as accepted', '1 comment']);
  });

  it('takes a caption under a table for its own, unless it stands over the next one', () => {
    const table = '<w:tbl><w:tr><w:tc>' + p('x') + '</w:tc></w:tr></w:tbl>';
    const say = (body: string): string[] => read({ styles: style('Cap', 'caption', '<w:rPr><w:b/></w:rPr>'), body }).chapters[0].blocks.map((b) => (b.as === 'table' ? `table ${b.caption ? runsSay(b.caption) : '-'}` : runsSay('runs' in b ? b.runs : [])));
    const cap = (text: string): string => p(text, '<w:pStyle w:val="Cap"/>');
    expect(say(table + cap('Table 1') + p('And on.') + table)).toEqual(['table Table 1', 'And on.', 'table -']);
    expect(say(cap('Table 1') + table + cap('Table 2') + table)).toEqual(['table Table 1', 'table Table 2']);
  });

  it('nests a list by the room at its side where it has no levels of its own', () => {
    const at = (id: string, left: number): string => `<w:abstractNum w:abstractNumId="${id}"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="-"/><w:pPr><w:ind w:left="${left}"/></w:pPr></w:lvl></w:abstractNum>`;
    const numbering = at('0', 360) + at('1', 720) + '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>';
    const depths = (body: string): number[] => read({ numbering, body }).chapters[0].blocks.flatMap((b) => (b.as === 'item' ? [b.depth] : []));
    expect(depths(p('a', list(1)) + p('b', list(2)) + p('c', list(2)) + p('d', list(1)))).toEqual([0, 1, 1, 0]);
    // On its own it is a list like any other.
    expect(depths(p('b', list(2)) + p('c', list(2)))).toEqual([0, 0]);
  });

  it('puts pictures with their words, sizes and captions where they are read', () => {
    const pages = read({
      styles: style('Cap', 'caption'),
      rels: [['i1', 'image', 'media/a.png'], ['i2', 'image', 'media/b.emf'], ['i3', 'image', 'https://tracker.example/p.png', true]],
      more: [{ name: 'word/media/a.png', data: png(400, 200) }, { name: 'word/media/b.emf', data: new Uint8Array(40) }],
      body: p(r('Before ') + drawing('i1', 200, 100, 'A hill') + r('after.')) + p(drawing('i1')) + p('Figure 1', '<w:pStyle w:val="Cap"/>') + p(drawing('i2')) + p(drawing('i3', 1, 1, 'A hill far away'))
    });
    expect(allLines(pages)).toEqual(['p: Before after.', 'picture word/media/a.png 200x100 "A hill"', 'picture word/media/a.png 100x50 / Figure 1', 'missing: A Windows drawing', 'missing: A picture kept on the web (A hill far away)']);
    expect(Object.keys(pages.pictures)).toEqual(['word/media/a.png']);
    expect(pages.pictures['word/media/a.png'].mime).toBe('image/png');
    expect(pages.left).toEqual(['1 picture from the web']);
  });

  it('follows links, bookmarks and fields, and drops an address that is not a web page or a letter', () => {
    const field = (code: string, shown: string): string => `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${code}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(shown)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const pages = read({
      rels: [['l1', 'hyperlink', 'https://example.org/a b', true], ['l2', 'hyperlink', 'javascript:alert(1)', true], ['l3', 'hyperlink', 'file:///etc/passwd', true]],
      body:
        p(`<w:hyperlink r:id="l1">${r('one')}</w:hyperlink> <w:hyperlink r:id="l2">${r('two')}</w:hyperlink><w:hyperlink r:id="l3">${r('three')}</w:hyperlink><w:hyperlink w:anchor="there">${r('four')}</w:hyperlink>`) +
        p(field(' HYPERLINK "mailto:a@example.org" ', 'five') + field(' REF there \\h ', 'six') + field(' PAGE ', '7')) +
        `<w:p><w:bookmarkStart w:id="0" w:name="there"/>${r('Here')}</w:p>`
    });
    expect(allLines(pages)).toEqual(['p: {link=https://example.org/a%20b|one}twothree{to=3|four}', 'p: {link=mailto:a@example.org|five}{to=3|six}7', 'p: Here']);
  });

  it('cuts the page numbers off its own list of contents, because there are none here', () => {
    const pages = read({
      styles: HEADS + style('TOC1', 'toc 1'),
      body: p(`<w:hyperlink w:anchor="_Toc1">${r('One')}<w:r><w:tab/></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> PAGEREF _Toc1 \\h </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${r('12')}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:hyperlink>`, '<w:pStyle w:val="TOC1"/>') + `<w:p><w:pPr><w:pStyle w:val="H1"/></w:pPr><w:bookmarkStart w:id="1" w:name="_Toc1"/>${r('One')}</w:p>`
    });
    expect(allLines(pages)).toEqual(['p: {to=2|One}', 'h1: One']);
  });

  it('keeps foot and end notes apart from the text, numbered as they come', () => {
    const pages = read({
      footnotes: `<w:footnote w:type="separator" w:id="-1">${p('sep')}</w:footnote><w:footnote w:id="5">${p('<w:r><w:footnoteRef/></w:r>' + r(' A note.'))}</w:footnote>`,
      endnotes: `<w:endnote w:id="2">${p('The end one.')}</w:endnote>`,
      body: p(r('Words') + '<w:r><w:footnoteReference w:id="5"/></w:r>' + r(' more') + '<w:r><w:endnoteReference w:id="2"/></w:r>')
    });
    expect(allLines(pages)).toEqual(['p: Words{shift=up note=f5|1} more{shift=up note=e2|i}']);
    expect(Object.fromEntries(Object.entries(pages.notes).map(([k, b]) => [k, lines(b, true)]))).toEqual({ f5: ['f5.1 p: A note.'], e2: ['e2.1 p: The end one.'] });
  });

  it('gives a raised figure as one, and names a note where it stands', () => {
    const up = '<w:vertAlign w:val="superscript"/>';
    const text = docxText(docx({
      footnotes: `<w:footnote w:id="5">${p('Before tax.')}</w:footnote>`,
      body: p(r('Rent 1,250') + '<w:r><w:footnoteReference w:id="5"/></w:r>' + r(' for 45 m') + r('2', up) + r(', the 1') + r('st', up) + r(' of 10') + r('23', up) + r(' H') + r('2', '<w:vertAlign w:val="subscript"/>') + r('O'))
    })).sections[0].text;
    expect(text).toBe('Rent 1,250 [note 1] for 45 m², the 1st of 10²³ H₂O\n\nNote 1: Before tax.');
  });

  it('says what is crossed out', () => {
    const struck = '<w:strike/>';
    const read = docxText(docx({ body: p(r('The rent is ') + r('900 ', struck) + r('950 euros.') + r(' None', `${struck}<w:b/>`) + r(' of it', struck)) }));
    expect(read.sections[0].text).toBe('The rent is ~~900~~ 950 euros.~~ None of it~~');
  });

  it('says what was ticked and chosen in a form', () => {
    const field = (facts: string): string => `<w:r><w:fldChar w:fldCharType="begin"><w:ffData>${facts}</w:ffData></w:fldChar></w:r><w:r><w:instrText> FORM </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
    const list = (result: string): string => field(`<w:ddList>${result}<w:listEntry w:val="Monthly"/><w:listEntry w:val="Weekly"/></w:ddList>`);
    expect(said({ body: p(field('<w:checkBox><w:default w:val="0"/><w:checked/></w:checkBox>') + r(' paid ') + list('<w:result w:val="1"/>') + r(', then ') + list('')) })).toEqual(['p: \u2611 paid Weekly, then Monthly']);
  });

  it('keeps every figure of a chart before the point, and says how many points it leaves out', () => {
    const points = (values: (string | number)[]): string => values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('');
    const chart = (values: (string | number)[]): string => `<c:chartSpace xmlns:c="c"><c:chart><c:plotArea><c:lineChart><c:ser><c:val><c:numRef><c:numCache>${points(values)}</c:numCache></c:numRef></c:val></c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>`;
    const rows = (values: (string | number)[]): string[] =>
      said({ rels: [['c1', 'chart', 'charts/chart1.xml']], more: [{ name: 'word/charts/chart1.xml', data: chart(values) }], body: p('<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><c:chart r:id="c1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>') }).slice(3);
    expect(rows(['12345678.123456789', '0.30000000000000004', '-0.000012345678', '7'])).toEqual(['  row [1] [12345678.123457]', '  row [2] [0.3]', '  row [3] [-0.0000123457]', '  row [4] [7]']);
    expect(rows(Array.from({ length: 200 }, (_, i) => i)).slice(-3)).toEqual(['  row [60] [59]', '  row [139 more points, not shown] []', '  row [200] [199]']);
  });

  it('writes the days and the shares of a chart as the chart does', () => {
    const cache = (format: string, values: number[]): string => `<c:numRef><c:numCache><c:formatCode>${format}</c:formatCode>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache></c:numRef>`;
    const data = `<c:chartSpace xmlns:c="c"><c:chart><c:plotArea><c:lineChart><c:ser><c:cat>${cache('mmm yyyy', [45292, 45323])}</c:cat><c:val>${cache('0.0%', [0.125, 0.5])}</c:val></c:ser><c:ser><c:val>${cache('General', [1.5, 2])}</c:val></c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>`;
    expect(said({ rels: [['c1', 'chart', 'charts/chart1.xml']], more: [{ name: 'word/charts/chart1.xml', data }], body: p('<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><c:chart r:id="c1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>') }).slice(3)).toEqual(['  row [Jan 2024] [12.5%] [1.5]', '  row [Feb 2024] [50.0%] [2]']);
  });

  it('reads a box of text once, an equation as a line, and a chart as its numbers', () => {
    const box = `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wps:txbx><w:txbxContent>${p('In the box')}</w:txbxContent></wps:txbx></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:textbox><w:txbxContent>${p('In the box')}</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r>`;
    const eq = '<m:oMathPara><m:oMath><m:r><m:t>x=</m:t></m:r><m:f><m:num><m:r><m:t>a+b</m:t></m:r></m:num><m:den><m:r><m:t>2c</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>';
    const chart = `<c:chartSpace xmlns:c="c" xmlns:a="a"><c:chart><c:title><c:tx><c:rich><a:p><a:r><a:t>Rain</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart><c:ser><c:tx><c:strRef><c:strCache><c:pt idx="0"><c:v>mm</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:strCache><c:pt idx="0"><c:v>May</c:v></c:pt><c:pt idx="1"><c:v>June</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:pt idx="0"><c:v>12.5</c:v></c:pt><c:pt idx="1"><c:v>8</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
    expect(
      said({
        rels: [['c1', 'chart', 'charts/chart1.xml']],
        more: [{ name: 'word/charts/chart1.xml', data: chart }],
        body: p(r('Beside it.') + box) + `<w:p>${eq}</w:p>` + p('<w:r><w:drawing><wp:inline><a:graphic><a:graphicData><c:chart r:id="c1"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>')
      })
    ).toEqual(['p: Beside it.', 'p: In the box', 'formula: x=(a+b)/(2c)', 'missing: A chart: Rain. Its numbers are in the table below', 'table', '  head [] [mm]', '  row [May] [12.5]', '  row [June] [8]']);
  });

  it('joins lines of code into one piece and keeps what is set in', () => {
    const mono = '<w:rFonts w:ascii="Courier New"/>';
    expect(said({ body: p('An ordinary paragraph that says what follows is a piece of code.') + p(r('if x:', mono)) + p(r('    go()', mono)) + p('Done, and more words after it.') })).toEqual([
      'p: An ordinary paragraph that says what follows is a piece of code.',
      'code: if x:\\n    go()',
      'p: Done, and more words after it.'
    ]);
  });

  it('knows where a new page starts, never twice and never at the ends', () => {
    expect(said({ body: p('a') + p('<w:r><w:br w:type="page"/></w:r>') + p('b', '<w:pageBreakBefore/>') + p('', '<w:sectPr/>') + p('c') + p('<w:r><w:br w:type="page"/></w:r>') })).toEqual(['p: a', 'page', 'p: b', 'page', 'p: c']);
  });

  it('knows right to left, its language, its title and its author', () => {
    const pages = read({
      core: '<dc:title>كتاب</dc:title><dc:creator>A. Writer</dc:creator>',
      styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault></w:docDefaults>',
      body: p(r('مرحبا بالعالم', '<w:rtl/>'), '<w:bidi/><w:jc w:val="start"/>')
    });
    expect(allLines(pages)).toEqual(['p rtl: مرحبا بالعالم']);
    expect([pages.title, pages.author, pages.language, pages.direction]).toEqual(['كتاب', 'A. Writer', 'ar-SA', 'rtl']);
  });

  it('reads a page put inside the document and says what it cannot open', () => {
    expect(
      said({
        rels: [['h', 'aFChunk', 'page.html'], ['x', 'aFChunk', 'other.bin']],
        more: [{ name: 'word/page.html', data: '<p>From <b>a page</b><script>alert(1)</script></p>' }, { name: 'word/other.bin', data: 'zzz' }],
        body: '<w:altChunk r:id="h"/><w:altChunk r:id="x"/>'
      }, true)
    ).toEqual(['1.1 p: From {bold|a page}', '2 missing: Another document, placed inside this one']);
  });
});

describe('a Word file: ids, words and refusals', () => {
  const parts = { styles: HEADS, body: p('One', '<w:pStyle w:val="H1"/>') + p('') + p('Some words here.') + p('Two', '<w:pStyle w:val="H1"/>') + p('Others.') };

  it('gives every block the same id every time, counted from the file and not from what is shown', () => {
    expect(said(parts, true)).toEqual(['1 h1: One', '3 p: Some words here.', '4 h1: Two', '5 p: Others.']);
    expect(read(parts)).toEqual(read(parts));
  });

  it('gives its words in parts with the place each starts at', () => {
    const text = docxText(docx(parts));
    expect(text.sections.map((s) => [s.label, s.at, s.text])).toEqual([['One', 'b:1', 'One\n\nSome words here.'], ['Two', 'b:4', 'Two\n\nOthers.']]);
    expect(text.outline).toEqual([{ title: 'One', at: 'b:1', depth: 0 }, { title: 'Two', at: 'b:4', depth: 0 }]);
  });

  it('refuses what is broken, empty or too large, each by its name', () => {
    const code = (run: () => unknown): string => {
      try {
        run();
        return 'read';
      } catch (error) {
        return (error as { code?: string }).code ?? String(error);
      }
    };
    expect(code(() => read({ body: '' }))).toBe('empty');
    expect(code(() => readDocx(makeZip([{ name: 'word/other.xml', data: '<a/>' }])))).toBe('damaged');
    expect(code(() => readDocx(new Uint8Array([1, 2, 3])))).toBe('damaged');
    expect(code(() => readDocx(docx({ body: p('x').repeat(50) }), { ...READ_CAPS, blocks: 20 }))).toBe('too-large');
    expect(code(() => read({ body: '<w:tbl><w:tr><w:tc>'.repeat(200) + '</w:tc></w:tr></w:tbl>'.repeat(200) }))).toBe('unsafe');
  });

  it('reads on when a part beside the text is broken', () => {
    const bytes = docx({ body: p('Still here.'), rels: [['s', 'styles', 'styles.xml'], ['n', 'numbering', 'gone.xml']], more: [{ name: 'word/styles.xml', data: '<w:styles><broken' }] });
    expect(allLines(readDocx(bytes))).toEqual(['p: Still here.']);
  });
});
