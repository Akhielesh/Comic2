// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from './caps.js';
import { inOrder, pptxText, readPptx, type SlidePiece } from './pptxText.js';
import { box, chartXml, frame, group, NS, para, picture, pptx, run, title, type DeckParts } from './slides.testkit.js';
import { png } from './words.testkit.js';
import { makeZip } from './zip.testkit.js';

const textOf = (deck: DeckParts, slide = 0): string => pptxText(pptx(deck)).sections.find((s) => s.at === `s:${slide + 1}`)?.text ?? '';
const kinds = (pieces: readonly SlidePiece[]): string[] => pieces.map((p) => (p.as === 'words' ? `${p.role ?? 'words'}: ${p.lines.map((l) => l.text).join(' / ')}` : p.as));

describe('slides as words', () => {
  it('gives every slide with words a section at its own place, and says which are hidden', () => {
    const read = pptxText(pptx({ core: '<dc:title>Rivers</dc:title><dc:creator>Mara</dc:creator>', slides: [{ body: title('One') }, { body: '' }, { body: title('Three'), hidden: true }] }));
    expect(read.sections.map((s) => [s.index, s.label, s.at, s.text])).toEqual([
      [0, 'Slide 1', 's:1', 'One'],
      [2, 'Slide 3 (hidden)', 's:3', 'Three']
    ]);
    expect(read).toMatchObject({ total: 3, pageCount: 3, wordless: 0, title: 'Rivers', author: 'Mara' });
    expect(read.outline).toEqual([
      { title: 'One', at: 's:1', depth: 0 },
      { title: 'Slide 2', at: 's:2', depth: 0 },
      { title: 'Three', at: 's:3', depth: 0 }
    ]);
  });

  it('reads lists with their levels, numbers and speaker notes', () => {
    const list = [
      para('Why'),
      para('Fast water digs', '<a:pPr lvl="1"/>'),
      para('How', '<a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>'),
      para('And then', '<a:pPr><a:buAutoNum type="arabicPeriod"/></a:pPr>'),
      para('No sign', '<a:pPr><a:buNone/></a:pPr>'),
      para('')
    ].join('');
    expect(textOf({ slides: [{ body: title('Plan') + box(list, undefined, { ph: 'idx="1"' }), notes: 'Wait for the doors.' }] })).toBe('Plan\n\n- Why\n  - Fast water digs\n1. How\n2. And then\nNo sign\n\nSpeaker notes:\nWait for the doors.');
  });

  it('says what is crossed out, and leaves the words of the slide as they are', () => {
    const body = box(para(run('Was ') + run('90', 'strike="sngStrike">') + run('0 ', 'strike="sngStrike" b="1">') + run('950 euros')));
    expect(textOf({ slides: [{ body }] })).toBe('Was ~~900~~ 950 euros');
    expect(kinds(readPptx(pptx({ slides: [{ body }] })).slides[0].pieces)).toEqual(['words: Was 900 950 euros']);
  });

  it('puts the title first wherever it was made, and boxes where a person would read them', () => {
    const body = box('Right body', [660, 300, 500, 300]) + box('Left body', [80, 300, 500, 300]) + box('Right head', [660, 220, 500, 70]) + box('Left head', [80, 220, 500, 70]) + title('Two sides');
    expect(textOf({ slides: [{ body }] })).toBe('Two sides\n\nLeft head\n\nLeft body\n\nRight head\n\nRight body');
  });

  it('reads cards row by row and keeps a group together', () => {
    const at = (x: number, y: number) => ({ x, y, w: 200, h: 100 });
    expect(inOrder([{ item: 'd', rect: at(260, 160) }, { item: 'b', rect: at(260, 0) }, { item: 'c', rect: at(0, 160) }, { item: 'a', rect: at(0, 0) }])).toEqual(['a', 'b', 'c', 'd']);
    expect(inOrder([{ item: 'left', rect: at(0, 0) }, { item: 'right', rect: at(260, 0) }], true)).toEqual(['right', 'left']);
    const cards = group([640, 200, 400, 200], box('2 head', [0, 0, 200, 40]) + box('2 text', [0, 50, 200, 40]), [0, 0, 200, 100]) + group([80, 200, 400, 200], box('1 head', [0, 0, 200, 40]) + box('1 text', [0, 50, 200, 40]), [0, 0, 200, 100]);
    expect(textOf({ slides: [{ body: cards }] })).toBe('1 head\n\n1 text\n\n2 head\n\n2 text');
  });

  it('places a box of a group on the slide', () => {
    const deck = readPptx(pptx({ slides: [{ body: group([640, 360, 640, 360], box('In', [100, 100, 100, 100]), [0, 0, 200, 200]) }] }));
    expect(deck).toMatchObject({ width: 1280, height: 720 });
    expect(deck.slides[0].pieces[0].box).toEqual({ x: 0.75, y: 0.75, width: 0.25, height: 0.25 });
  });

  it('takes the place of a box from the layout and from the master behind it', () => {
    const { pieces } = readPptx(pptx({ slides: [{ body: title('T') + box('Second', undefined, { ph: 'idx="2"' }) + box('First', undefined, { ph: 'idx="1"' }) }] })).slides[0];
    expect(pieces.map((p) => p.box?.y)).toEqual([0.0556, 0.25, 0.25]);
    expect(pieces.map((p) => p.box?.x)).toEqual([0.0625, 0.5469, 0.0625]);
  });

  it('finds a title nobody marked as one, but does not make one out of a list', () => {
    const large = run('A river again', 'sz="4000">');
    const first = readPptx(pptx({ slides: [{ body: box(para('Small words that say something'), [80, 300, 800, 100]) + box(para(large), [80, 40, 800, 90]) }, { body: box(para('- only') + para('lines') + para('here'), [0, 0, 100, 100]) }] }));
    expect(first.slides.map((s) => s.title)).toEqual(['A river again', '']);
  });

  it('reads tables, charts and what a picture shows; not a picture that shows nothing worth a word', () => {
    const cell = (t: string, more = ''): string => `<a:tc${more}><a:txBody><a:bodyPr/>${para(t)}</a:txBody></a:tc>`;
    const table = frame('http://schemas.openxmlformats.org/drawingml/2006/table', `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid/><a:tr h="1">${cell('Town')}${cell('Cost')}</a:tr><a:tr h="1">${cell('Aldern', ' gridSpan="2"')}${cell('', ' hMerge="1"')}</a:tr></a:tbl>`, [80, 200, 500, 100]);
    const chart = frame('http://schemas.openxmlformats.org/drawingml/2006/chart', '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rChart"/>', [80, 320, 500, 100]);
    const deck: DeckParts = {
      slides: [
        {
          body: table + chart + picture('rPic', [80, 440, 100, 100], 'A heron in shallow water') + picture('rPic', [80, 560, 100, 100], 'image1.png'),
          rels: [['rChart', 'chart', '../charts/chart1.xml'], ['rPic', 'image', '../media/image1.png']]
        }
      ],
      parts: [
        { name: 'ppt/charts/chart1.xml', data: chartXml('Fish', ['2016', '2024'], { Upper: [120, 520], Lower: [90, 300] }) },
        { name: 'ppt/media/image1.png', data: png(10, 10) }
      ]
    };
    expect(textOf(deck)).toBe('Town | Cost\nAldern\n\nChart: Fish\n2016: Upper 120, Lower 90\n2024: Upper 520, Lower 300\n\nPicture: A heron in shallow water');
    expect(kinds(readPptx(pptx(deck)).slides[0].pieces)).toEqual(['table', 'chart', 'picture', 'picture']);
  });

  it('keeps every value of a table under its own heading where cells are joined', () => {
    const cell = (t: string, more = ''): string => `<a:tc${more}><a:txBody><a:bodyPr/>${para(t)}</a:txBody></a:tc>`;
    const row = (...cells: string[]): string => `<a:tr h="1">${cells.join('')}</a:tr>`;
    const table = `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid/>${row(cell('Region'), cell('Sales', ' gridSpan="2"'), cell('', ' hMerge="1"'), cell('Staff'))}${row(cell('North', ' rowSpan="2"'), cell('10'), cell('20'), cell('3'))}${row(cell('', ' vMerge="1"'), cell('11'), cell('21'), cell('4'))}</a:tbl>`;
    expect(textOf({ slides: [{ body: frame('http://schemas.openxmlformats.org/drawingml/2006/table', table, [80, 200, 500, 100]) }] })).toBe('Region | Sales |  | Staff\nNorth | 10 | 20 | 3\n(as above) | 11 | 21 | 4');
  });

  it('goes on counting after a line further in, and starts again after one that stands beside the steps', () => {
    const step = (t: string, level = 0): string => para(t, `<a:pPr lvl="${level}"><a:buAutoNum type="arabicPeriod"/></a:pPr>`);
    const dash = (t: string, level: number): string => para(t, `<a:pPr lvl="${level}"><a:buChar char="-"/></a:pPr>`);
    expect(textOf({ slides: [{ body: box(step('Open') + dash('slowly', 1) + step('Look') + step('left', 1) + step('right', 1) + step('Close') + dash('Then', 0) + step('Again'), [80, 200, 500, 300]) }] })).toBe(
      '1. Open\n  - slowly\n2. Look\n  1. left\n  2. right\n3. Close\n- Then\n1. Again'
    );
  });

  it('gives the first points and the last one of a long line, and says how many it leaves out', () => {
    const days = Array.from({ length: 200 }, (_, i) => `Day ${i + 1}`);
    const body = frame('http://schemas.openxmlformats.org/drawingml/2006/chart', '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rChart"/>', [80, 320, 500, 100]);
    const deck = (count: number): DeckParts => ({ slides: [{ body, rels: [['rChart', 'chart', '../charts/chart1.xml']] }], parts: [{ name: 'ppt/charts/chart1.xml', data: chartXml('Level', days.slice(0, count), { mm: days.slice(0, count).map((_, i) => 1_000_000 + i) }) }] });
    const said = textOf(deck(200)).split('\n');
    expect(said).toHaveLength(63);
    expect(said.slice(-3)).toEqual(['Day 60: 1000059', '139 more points, not shown', 'Day 200: 1000199']);
    expect(textOf(deck(61)).split('\n').slice(-2)).toEqual(['Day 60: 1000059', 'Day 61: 1000060']);
  });

  it('writes raised and lowered figures as such', () => {
    expect(textOf({ slides: [{ body: box(para(`${run('6.02 x 10')}${run('23', 'baseline="30000">')}${run(' of CO')}${run('2', 'baseline="-25000">')}`), [80, 200, 500, 100]) }] })).toBe('6.02 x 10²³ of CO₂');
  });

  it('reads a drawing made from a list as that list', () => {
    const point = (id: string, words = '', type = 'node'): string => `<dgm:pt modelId="${id}" type="${type}"><dgm:t><a:bodyPr/>${para(words)}</dgm:t></dgm:pt>`;
    const link = (from: string, to: string, at: number, type = 'parOf'): string => `<dgm:cxn modelId="${from}${to}" type="${type}" srcId="${from}" destId="${to}" srcOrd="${at}"/>`;
    const data = `<dgm:dataModel xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><dgm:ptLst>${point('0', '', 'doc')}${point('2', 'Dig')}${point('1', 'Plan')}${point('3', 'Eleven months')}${point('9', 'between', 'sibTrans')}</dgm:ptLst><dgm:cxnLst>${link('0', '2', 1)}${link('0', '1', 0)}${link('1', '3', 0)}${link('9', '9', 0, 'presOf')}</dgm:cxnLst></dgm:dataModel>`;
    const body = frame('http://schemas.openxmlformats.org/drawingml/2006/diagram', '<dgm:relIds xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram" r:dm="rData" r:lo="x" r:qs="x" r:cs="x"/>', [80, 200, 500, 100]);
    expect(textOf({ slides: [{ body, rels: [['rData', 'diagramData', '../diagrams/data1.xml']] }], parts: [{ name: 'ppt/diagrams/data1.xml', data }] })).toBe('- Plan\n  - Eleven months\n- Dig');
  });

  it('leaves out what stands on every slide, hidden boxes, and a branch it does not know', () => {
    const body = `${title('T')}${box('12 May', undefined, { ph: 'type="dt" idx="10"' })}${box('Not seen', [0, 0, 10, 10], { hidden: true })}<mc:AlternateContent><mc:Choice Requires="cx9">${box('New', [80, 300, 10, 10])}</mc:Choice><mc:Fallback>${box('Old', [80, 300, 10, 10])}</mc:Fallback></mc:AlternateContent>${box(`${para(`${run('Page ')}<a:fld id="{1}" type="slidenum"><a:t>‹#›</a:t></a:fld>`)}`, [80, 400, 10, 10])}`;
    expect(textOf({ slides: [{ body: '' }, { body }] }, 1)).toBe('T\n\nOld\n\nPage 2');
  });

  it('marks lines written from the right', () => {
    const { pieces } = readPptx(pptx({ slides: [{ body: box('الماء يعود إلى مجراه', [80, 200, 500, 100]) }] })).slides[0];
    expect(pieces[0]).toMatchObject({ lines: [{ direction: 'rtl' }] });
  });

  it('takes named groups of slides as the upper level of the contents', () => {
    const more = '<p:extLst><p:ext uri="{x}"><p14:sectionLst><p14:section name="Start" id="{a}"><p14:sldIdLst><p14:sldId id="256"/></p14:sldIdLst></p14:section><p14:section name="Numbers" id="{b}"><p14:sldIdLst><p14:sldId id="257"/><p14:sldId id="258"/></p14:sldIdLst></p14:section></p14:sectionLst></p:ext></p:extLst>';
    expect(pptxText(pptx({ more, slides: [{ body: title('A') }, { body: title('B') }, { body: title('C') }] })).outline.map((o) => `${o.depth} ${o.title} ${o.at}`)).toEqual(['0 Start s:1', '1 A s:1', '0 Numbers s:2', '1 B s:2', '1 C s:3']);
  });

  it('keeps the other slides when one is broken, and refuses a file with none or with too many', () => {
    const good = { body: title('Good') };
    const deck = pptx({ slides: [good, { body: '<p:sp>' }] });
    expect(readPptx(deck).slides.map((s) => s.title)).toEqual(['Good', '']);
    expect(() => readPptx(pptx({ slides: [{ body: '<p:sp>' }] }))).toThrow(expect.objectContaining({ code: 'damaged' }));
    expect(() => readPptx(pptx({ slides: [] }))).toThrow(expect.objectContaining({ code: 'empty' }));
    expect(() => readPptx(pptx({ slides: [good, good, good] }), { ...READ_CAPS, slides: 2 })).toThrow(expect.objectContaining({ code: 'too-large' }));
    expect(() => readPptx(makeZip([{ name: 'a.txt', data: 'x' }]))).toThrow(expect.objectContaining({ code: 'damaged' }));
  });

  it('stops at the limit of words', () => {
    const deck = pptx({ slides: [{ body: title('abcdef') }, { body: title('ghi') }] });
    expect(pptxText(deck, { ...READ_CAPS, textCharacters: 4 }).sections.map((s) => s.text)).toEqual(['abcd']);
  });
});

describe('how much there is to draw on a slide', () => {
  const heavy = (deck: DeckParts): number => readPptx(pptx(deck)).slides[0].shapes;
  const table = (rows: number, columns: number): string => frame('http://schemas.openxmlformats.org/drawingml/2006/table', `<a:tbl>${`<a:tr h="1">${`<a:tc><a:txBody><a:bodyPr/>${para('1')}</a:txBody></a:tc>`.repeat(columns)}</a:tr>`.repeat(rows)}</a:tbl>`, [0, 0, 100, 100]);
  it('counts shapes, and cells, pieces of text and charts as what they take beside one', () => {
    expect(heavy({ slides: [{ body: title('One') + box('Two', [0, 0, 10, 10]) + group([0, 0, 10, 10], box('Three', [0, 0, 5, 5])) }] })).toBeLessThan(15);
    // Ordinary tables and long texts are far from the limit (slidesDraw.ts: 900 on a phone), thousands of cells are not.
    expect(heavy({ slides: [{ body: table(40, 12) + box(para(run('word ').repeat(1_500)), [0, 0, 10, 10]) }] })).toBeLessThan(300);
    expect(heavy({ slides: [{ body: table(200, 200) }] })).toBeGreaterThan(2_500);
    expect(heavy({ slides: [{ body: box(para(run('a').repeat(60_000)), [0, 0, 10, 10]) }] })).toBeGreaterThan(2_500);
    // A line with very many points is light, one with millions is not.
    const line = (points: number): string => box('', [0, 0, 10, 10], { sp: `<a:custGeom><a:pathLst><a:path>${'<a:lnTo><a:pt x="1" y="2"/></a:lnTo>'.repeat(points)}</a:path></a:pathLst></a:custGeom>` });
    expect(heavy({ slides: [{ body: line(30_000) }] })).toBeLessThan(400);
  });
  it('counts what its layout and the slides behind it bring, and a chart each time it stands there', () => {
    const shapes = box('x', [0, 0, 5, 5]).repeat(3_000);
    const layout = pptx({ slides: [{ body: title('T') }] });
    expect(readPptx(layout).slides[0].shapes).toBeLessThan(15);
    const crowded = pptx({ slides: [{ body: title('T'), rels: [['rLayout', 'slideLayout', '../slideLayouts/crowded.xml']] }], parts: [{ name: 'ppt/slideLayouts/crowded.xml', data: `<p:sldLayout ${NS}><p:cSld><p:spTree>${shapes}</p:spTree></p:cSld></p:sldLayout>` }] });
    expect(readPptx(crowded).slides[0].shapes).toBeGreaterThan(2_500);
    const chart = frame('http://schemas.openxmlformats.org/drawingml/2006/chart', '<c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rChart"/>', [0, 0, 10, 10]);
    const parts = [{ name: 'ppt/charts/chart1.xml', data: chartXml('Rain', ['May'], { Rain: [1] }) }];
    expect(heavy({ slides: [{ body: chart.repeat(4), rels: [['rChart', 'chart', '../charts/chart1.xml']] }], parts })).toBeLessThan(300);
    expect(heavy({ slides: [{ body: chart.repeat(200), rels: [['rChart', 'chart', '../charts/chart1.xml']] }], parts })).toBeGreaterThan(2_500);
  });
});
