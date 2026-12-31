import { describe, expect, it } from 'vitest';
import { cssLook, CssSheet } from './cssLook.js';
import { htmlText, readHtml } from './html.js';
import { htmlTree } from './htmlTree.js';
import { rebuildSvg } from './svgPicture.js';
import { allLines, lines } from './words.testkit.js';
import { textOf } from './xml.js';

const bytes = (html: string): Uint8Array => new TextEncoder().encode(html);
const read = (html: string) => readHtml(bytes(html));
const said = (html: string, ids = false): string[] => allLines(read(html), ids);

describe('a page as a tree', () => {
  it('closes what the writer left open and keeps a stray sign as a word', () => {
    expect(said('<p>one<p>two<ul><li>a<li>b<ul><li>c</ul></ul>3 < 4 & 5 &lt; 6 &amp;c &nbsp;&hellip;')).toEqual(['p: one', 'p: two', '- a', '- b', '  - c', 'p: 3 < 4 & 5 < 6 &c \u00a0…']);
    expect(said('<table><tr><td>a<td>b<tr><td>c<td>d</table>x')).toEqual(['table', '  row [a] [b]', '  row [c] [d]', 'p: x']);
  });
  it('reads what was written in the wrong order as a browser does', () => {
    // The rows of a table's head stay in it.
    expect(said('<table><thead><tr><td>Month<td>Level</tr></thead><tbody><tr><td>May<td>4</tr></tbody></table>')).toEqual(['table', '  head [Month] [Level]', '  row [May] [4]']);
    // A mark that ends inside a paragraph it began outside of ends there, and the paragraph goes on.
    expect(said('<b><pre></b>one<b>\n two</pre></b><p>three</p>')).toEqual(['code: one\\n two', 'p: three']);
    expect(said('<b><p>one</b> two <i>three</i></p><p>four</p>')).toEqual(['p: {bold|one} two {italic|three}', 'p: four']);
    expect(said('<b><div><p>one</b> two</p>three</div>four')).toEqual(['p: one two', 'p: three', 'p: four']);
    // A link ends where the next one starts, a heading with any heading's end, and a frame of words ends no paragraph.
    expect(said('<p><a href="https://a.example">a <a href="https://b.example">b</a> c</p>')).toEqual(['p: {link=https://a.example/|a }{link=https://b.example/|b} c']);
    expect(said('<h2>Two</h3><p>one</p>')).toEqual(['h2: Two', 'p: one']);
    expect(said('<ul><li><span>a<p>b</span> c</p><li>d</ul>')).toEqual(['- a', 'p in1: b c', '- d']);
  });
  it('is not taken in by a tag that never ends, a comment or a quote', () => {
    expect(textOf(htmlTree('a<!-- <b>no</b> -->b<img alt="x > y">c<a href=x>d</a'))).toContain('abcd');
    expect(() => htmlTree('<'.repeat(50_000))).not.toThrow();
    expect(() => htmlTree('<div '.repeat(20_000))).not.toThrow();
    expect(() => said('<div>'.repeat(5000) + 'deep')).not.toThrow();
  });
});

describe('a page with very much in it', () => {
  // Each took a minute or more, or is where one would be made.
  it.each([
    ['names on parts that are not shown', Array.from({ length: 60_000 }, (_, i) => `<i hidden id="n${i}">x</i>`).join('')],
    ['main parts in main parts', `${'<main>'.repeat(200)}${'<p>word word</p>'.repeat(20_000)}`],
    ['a class on everything, and rules for it', `<style>${Array.from({ length: 300 }, (_, i) => `.a${i} .b{color:#${100 + i}}`).join('')}</style>${'<p class="b">x</p>'.repeat(3_000)}`]
  ])('%s', (_what, html) => {
    const from = performance.now();
    expect(read(`${html}<p>the end</p>`).chapters[0].blocks.length).toBeGreaterThan(0);
    expect(performance.now() - from).toBeLessThan(15_000);
  });
});

describe('a kept page: words and their looks', () => {
  it('leaves out hidden rows and cells, keeps the number of an empty line, and says what is crossed out', () => {
    expect(said('<table><tr><td>a<td>b<td style="display:none">c</tr><tr hidden><td>d<td>e</tr><tr style="display: none"><td>f<td>g</tr><tr><td>h<td>i</tr></table><ol><li>one<li><li>three</ol>')).toEqual(['table', '  row [a] [b]', '  row [h] [i]', '1. one', '2. ', '3. three']);
    expect(htmlText(bytes('<p>Now <del>900 </del><ins>950</ins>.</p>')).sections[0].text).toBe('Now ~~900~~ 950.');
  });
  it('keeps what words mean and squeezes the space between them', () => {
    expect(said('<p>  A <b>bold</b>  and\n <em>slanted <strong>both</strong></em> H<sub>2</sub>O <mark>pen</mark> <s>no</s> <code>x</code> <q>said</q><br>next  </p>')).toEqual([
      'p: A {bold|bold} and {italic|slanted }{bold italic|both} H{shift=down|2}O {mark=#fff3a3|pen} {strike|no} {code|x} “said”\nnext'
    ]);
  });
  it('reads headings, quotes, code, lists of facts, lines and formulas', () => {
    expect(
      said('<h1>T</h1><blockquote><p>q</p></blockquote><pre class="language-js"><code>a\n  b</code></pre><dl><dt>word</dt><dd>what it means</dd></dl><hr><math display="block"><mfrac><mi>a</mi><mn>2</mn></mfrac></math><details><summary>More</summary>inside</details>')
    ).toEqual(['h1: T', 'quote: q', 'code js: a\\n  b', 'p: {bold|word}', 'p in1: what it means', 'rule', 'formula: a/2', 'p: {bold|More}', 'p: inside']);
  });
  it('counts lists the way the page asks', () => {
    expect(said('<ol start="3"><li>a<li value="7">b<li>c</ol><ol reversed><li>x<li>y</ol><ol type="a"><li>p<ol type="I"><li>q</ol></ol><ul><li><input type="checkbox" checked>done</ul>')).toEqual(['3. a', '7. b', '8. c', '2. x', '1. y', 'a. p', '  I. q', '\u2611 done']);
  });
  it('joins cells, takes the caption and treats a table of one column as a frame', () => {
    expect(said('<table><caption>Cap</caption><thead><tr><th>A<th colspan=2>B</thead><tr><th rowspan=2>r<td bgcolor="#ff0000">1<td>2<tr><td>3<td>4</table><table><tr><td><p>framed</table>')).toEqual([
      'table / Cap', '  head [A] [>2 B]', '  row [v2 {bold|r}] [#ff0000 1] [2]', '  row [3] [4]', 'p: framed'
    ]);
  });
  it('writes small reading letters over their words, not among them', () => {
    expect(said('<p>これは<ruby>漢<rt>かん</rt>字<rp>(</rp><rt>じ</rt><rp>)</rp></ruby>です</p>')).toEqual(['p: これは{over=かん|漢}{over=じ|字}です']);
  });
  it('shows what only a script would open, because none is run', () => {
    expect(said('<style>.fold{display:none}</style><h2>Hours</h2><div class="fold"><p>From nine to five.</p></div>')).toEqual(['h2: Hours', 'p: From nine to five.']);
  });
  it('listens to the page’s own styles, for what they mean only', () => {
    expect(said('<style>.x{font-style:italic}.y{display:none}h1.big{text-align:center;color:red}p span.b{font-weight:700}@media print{p{display:none}}</style><h1 class="big">T</h1><p>a <span class="x">b</span> <span class="b">c</span></p><p style="display:none">d</p><p hidden>e</p>')).toEqual(['h1 center: T', 'p: a {italic|b} {bold|c}']);
  });
});

describe('a kept page: nothing of it runs or is fetched', () => {
  it('drops scripts, forms, frames, addresses and handlers, and says what is missing', () => {
    const pages = read(
      '<p onclick="x()">Words <a href="javascript:x()">one</a> <a href="https://example.org/a">two</a> <a href=" data:text/html,x">three</a></p><script>bad()</script><iframe src="https://example.org"></iframe><img src="https://example.org/t.gif"><img src="//example.org/h.png" alt="A hill"><img src="pic.png"><form><input value="secret"><button>Send</button><select><option>1</select></form><video src="x.mp4"></video><noscript>no</noscript><object data="x"></object>'
    );
    expect(allLines(pages)).toEqual(['p: Words one {link=https://example.org/a|two} three', 'missing: A picture kept on the web (A hill)']);
    expect(pages.left).toEqual(['1 embedded page', '2 pictures from the web', '1 picture that did not come with the page', '1 video', '1 embedded file']);
    expect(JSON.stringify(pages)).not.toMatch(/<\w|onclick|javascript|script/i);
  });
  it('draws a vector again from its shapes alone', () => {
    const svg =
      '<svg viewBox="0 0 100 50" onload="x()"><style>@import url(https://example.org)</style><script>x()</script><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect width="10" height="10" fill="url(#g)" onclick="x()"/><rect fill="url(https://example.org/x)" style="stroke:blue;background:url(https://example.org/y)"/><image href="https://example.org/i.png"/><use href="https://example.org/s.svg#a"/><a href="https://example.org"><circle r="3"/></a><foreignObject><p>x</p></foreignObject><text>5 &lt; 6</text></svg>';
    const drawn = rebuildSvg(htmlTree(svg).children[0] as never);
    expect(drawn).toMatchObject({ width: 100, height: 50 });
    expect(drawn?.svg).toContain('fill="url(#g)"');
    expect(drawn?.svg).toContain('5 &lt; 6');
    expect(drawn?.svg).not.toMatch(/example|script|onload|onclick|foreign|import|image|<a /i);
    const pages = read(`<p>x</p>${svg}`);
    expect(Object.values(pages.pictures).map((p) => p.mime)).toEqual(['image/svg+xml']);
  });
  it('takes a picture written into the page', () => {
    const pages = read('<figure><img alt="Dot" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><figcaption>One <i>dot</i></figcaption></figure>');
    expect(allLines(pages)).toEqual(['picture picture-1 1x1 "Dot" / One {italic|dot}']);
  });
});

describe('a kept page: places', () => {
  it('leads links to blocks and notes to their words', () => {
    const pages = read('<h2 id="a">A</h2><p>See <a href="#b">below</a>.<sup><a href="#n1" id="r1">1</a></sup> <a href="#nowhere">x</a></p><h2 id="b">B</h2><p id="n1"><a href="#r1">1</a>. A note. <a href="#r1">↩</a></p>');
    expect(allLines(pages, true)).toEqual(['1 h2: A', '2 p: See {to=7|below}.{shift=up note=#n1 to=8|1} x', '7 h2: B', '8 p: {to=2|1}. A note. {to=2|↩}']);
    expect(lines(pages.notes['#n1'], true)).toEqual(['8 p: A note.']);
  });
  it('gives the same ids whether or not a browser put in what the writer left out', () => {
    const short = said('<table><tr><td>a</td><td>b</td></tr></table><p>c</p>', true);
    expect(said('<html><head></head><body><table><tbody><tr><td>a</td><td>b</td></tr></tbody></table><p>c</p></body></html>', true)).toEqual(short);
  });
  it('reads the main part of a page and leaves out what stands around it', () => {
    const pages = read(`<html lang="fr"><head><title>Un titre</title><meta name="author" content="B. Field"></head><body><header>Site</header><nav>Menu</nav><main><h1>Un titre</h1><p>${'Des mots. '.repeat(60)}</p></main><footer>Foot</footer></body></html>`);
    expect(allLines(pages).map((l) => l.slice(0, 12).trim())).toEqual(['h1: Un titre', 'p: Des mots.']);
    expect([pages.title, pages.author, pages.language, pages.left]).toEqual(['Un titre', 'B. Field', 'fr', ['menus and side columns']]);
  });
  it('gives its words in parts', () => {
    expect(htmlText(bytes('<h1>One</h1><p>a</p><h1>Two</h1><p>b</p>')).sections.map((s) => [s.label, s.at])).toEqual([['One', 'b:1'], ['Two', 'b:3']]);
  });
});

describe('a style sheet', () => {
  it('weighs its rules: a name over a kind, a later one over an earlier one', () => {
    const sheet = new CssSheet();
    sheet.add('/* c */ p{font-style:italic} .n{font-style:normal;text-align:right} div .n{text-align:center} p:hover{display:none} #i{font-weight:bold}');
    expect(sheet.lookOf({ name: 'p', classes: [] }, [])).toEqual({ italic: true });
    expect(sheet.lookOf({ name: 'p', classes: ['n'] }, [])).toEqual({ italic: false, align: 'end' });
    expect(sheet.lookOf({ name: 'p', classes: ['n'], id: 'i' }, [{ name: 'div', classes: [] }])).toEqual({ italic: false, align: 'center', bold: true });
    expect(cssLook('width:3px;margin:0')).toBeNull();
  });
});
