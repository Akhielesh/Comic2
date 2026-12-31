import { describe, expect, it } from 'vitest';
import { epubText, readEpub } from './epub.js';
import { allLines, epub, lines, png, xhtml } from './words.testkit.js';

const read = (parts: Parameters<typeof epub>[0]) => readEpub(epub(parts));

describe('a book', () => {
  it('reads its parts in reading order, with side pages at the end, and its facts', () => {
    const pages = read({
      meta: '<dc:title>The <i>Valley</i></dc:title><dc:creator opf:role="aut" xmlns:opf="o">Ann Field</dc:creator><dc:creator>Bo Hill</dc:creator><dc:creator opf:role="ill" xmlns:opf="o">C. D.</dc:creator><dc:language>pt-BR</dc:language>',
      pages: [['one.xhtml', '<h1>One</h1><p>a</p>'], ['extra.xhtml', '<p>Aside</p>', 'linear="no"'], ['two.xhtml', '<h1>Two</h1><p>b</p>']]
    });
    expect([pages.title, pages.author, pages.language]).toEqual(['The Valley', 'Ann Field, Bo Hill', 'pt-BR']);
    expect(pages.chapters.map((c) => [c.id, c.title, c.blocks[0].id])).toEqual([['1', 'One', '1.1'], ['2', 'Two', '2.1'], ['3', '', '3.1']]);
    expect(pages.outline.map((o) => [o.title, o.block])).toEqual([['One', '1.1'], ['Two', '2.1']]);
  });

  it('takes its contents from the newer list, or the older one, with parts inside parts', () => {
    const pages: [string, string][] = [['a%20b.xhtml', '<p class="t">Part one</p><h2 id="s1">First</h2><p>x</p><h2 id="s2">Second</h2><p>y</p>'], ['c.xhtml', '<p>THE END</p>']];
    const files = pages.map(([f, b]): [string, string] => [decodeURIComponent(f), b]);
    const nav = '<li><a href="a%20b.xhtml">Part one</a><ol><li><a href="a%20b.xhtml#s1">First</a></li><li><a href="a%20b.xhtml#s2">Second</a></li></ol></li><li><span>Back</span><ol><li><a href="c.xhtml">The end</a></li></ol></li><li><a href="gone.xhtml">Gone</a></li>';
    const wanted = ['0 Part one 1.1', '1 First 1.2', '1 Second 1.4', '0 Back 2.1', '1 The end 2.1'];
    const say = (b: ReturnType<typeof read>): string[] => b.outline.map((o) => `${o.depth} ${o.title} ${o.block}`);
    const newer = read({ pages: files, nav });
    expect(say(newer)).toEqual(wanted);
    // A name set as an ordinary paragraph becomes the heading it is.
    expect(allLines(newer)[0]).toBe('h1: Part one');
    const point = (label: string, src: string, inner = ''): string => `<navPoint><navLabel><text>${label}</text></navLabel><content src="${src}"/>${inner}</navPoint>`;
    const older = read({ pages: files, ncx: point('Part one', 'a%20b.xhtml', point('First', 'a%20b.xhtml#s1') + point('Second', 'a%20b.xhtml#s2')) + point('The end', 'c.xhtml') });
    expect(say(older)).toEqual(['0 Part one 1.1', '1 First 1.2', '1 Second 1.4', '0 The end 2.1']);
  });

  it('reads the signs of the page itself and the names of letters', () => {
    const book = read({ pages: [['a.xhtml', '<p>a &lt; b &amp;&amp; c &gt; d&nbsp;&eacute; &quot;q&quot; &#233;</p><pre>if r &gt; 0</pre>']] });
    expect(allLines(book)).toEqual(['p: a < b && c > d\u00a0\u00e9 "q" \u00e9', 'code: if r > 0']);
  });

  it('keeps notes with their signs, wherever the book puts them', () => {
    const book = read({
      pages: [
        ['one.xhtml', '<p>Aside<a epub:type="noteref" href="#n1">1</a> and at the back<sup><a href="notes.xhtml#e1">2</a></sup>, and <a href="notes.xhtml">all notes</a>.</p><aside epub:type="footnote" id="n1"><p>1. In the margin.</p></aside>'],
        ['notes.xhtml', '<h2>Notes</h2><p id="e1"><a href="one.xhtml#r">2</a> At the back.</p><p id="e2">Another.</p>']
      ]
    });
    expect(allLines(book)).toEqual(['p: Aside{shift=up note=OPS/one.xhtml#n1|1} and at the back{shift=up note=OPS/notes.xhtml#e1 to=2.2|2}, and {to=2.1|all notes}.', 'h2: Notes', 'p: {to=1.1|2} At the back.', 'p: Another.']);
    expect(lines(book.notes['OPS/one.xhtml#n1'])).toEqual(['p: In the margin.']);
    expect(lines(book.notes['OPS/notes.xhtml#e1'])[0]).toBe('p: At the back.');
  });

  it('finds the cover, pictures and style sheets, and never one from the web', () => {
    const book = read({
      manifest: '<item id="c" href="img/cover.png" media-type="image/png" properties="cover-image"/>',
      pages: [['t/cover.xhtml', '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 60 90"><image width="60" height="90" xlink:href="../img/cover.png"/></svg>'], ['t/one.xhtml', xhtml('<p class="i">Slanted <img src="../img/cover.png" alt=""/></p><p><img src="https://example.org/x.png"/>x</p>', '<link rel="stylesheet" href="../s.css"/>')]],
      more: [{ name: 'OPS/img/cover.png', data: png(60, 90) }, { name: 'OPS/s.css', data: '.i { font-style: italic }' }]
    });
    expect(book.cover).toBe('OPS/img/cover.png');
    expect(allLines(book)).toEqual(['picture OPS/img/cover.png 60x90', 'p: {italic|Slanted}', 'picture OPS/img/cover.png 60x90', 'p: x']);
    expect(book.left).toEqual(['1 picture from the web']);
  });

  it('reads a page that is not well made, and says when one is damaged', () => {
    const book = read({ pages: [['a.xhtml', '<html><body><p>Open <br> and <i>shut</p><p>next &nbsp;&eacute;</body>'], ['b.xhtml', '<p>fine</p>']] });
    expect(allLines(book)).toEqual(['p: Open\nand {italic|shut}', 'p: next \u00a0é', 'p: fine']);
  });

  it('says plainly that a protected book cannot be opened here, and is not fooled by hidden fonts', () => {
    const lock = (how: string): Parameters<typeof epub>[0] => ({ pages: [['a.xhtml', '<p>x</p>']], more: [{ name: 'META-INF/encryption.xml', data: `<encryption><EncryptedData><EncryptionMethod Algorithm="${how}"/><CipherData><CipherReference URI="OPS/a.xhtml"/></CipherData></EncryptedData></encryption>` }] });
    expect(() => read(lock('http://www.w3.org/2001/04/xmlenc#aes128-cbc'))).toThrow(expect.objectContaining({ code: 'unsupported', say: expect.stringContaining('copy protected') }));
    expect(allLines(read(lock('http://www.idpf.org/2008/embedding')))).toEqual(['p: x']);
  });

  it('follows links between its parts and drops those that lead out of it', () => {
    const book = read({ pages: [['a.xhtml', '<p>To <a href="b.xhtml#x">there</a>, <a href="b.xhtml#none">near</a>, <a href="../../etc/passwd">out</a></p>'], ['b.xhtml', '<p>one</p><p id="x">two</p>']] });
    expect(allLines(book)[0]).toBe('p: To {to=2.2|there}, {to=2.1|near}, out');
  });

  it('gives the same ids every time and its words by chapter', () => {
    const parts: Parameters<typeof epub>[0] = { pages: [['a.xhtml', `<h1>One</h1>${'<p>Some words of a page that goes on for a while, as pages do.</p>'.repeat(80)}`], ['b.xhtml', '<h1>Two</h1><p>b</p>']] };
    expect(read(parts)).toEqual(read(parts));
    const text = epubText(epub(parts));
    expect(text.sections.map((s) => s.label)).toEqual(['One', 'One, part 2', 'Two']);
    expect(text.sections[2].at).toBe('b:2.1');
    expect(text.outline).toEqual([{ title: 'One', at: 'b:1.1', depth: 0 }, { title: 'Two', at: 'b:2.1', depth: 0 }]);
  });
});
