import { describe, expect, it } from 'vitest';
import { importsIn, withoutImports } from './pageModules';
import {
  asPageBlock, editPage, fencesIn, hasPageEdit, isWebPage, isWholePage, joinPageRest, lastPageIn, pageScripts, replaceEdits, replaceFence,
  webPageTitle, withoutPages
} from './websitePage';

const PAGE = '<!doctype html>\n<html>\n<head><title>Tide &amp; Co</title></head>\n<body>\n  <h1>Tide</h1>\n  <p>One</p>\n  <p>Two</p>\n</body>\n</html>';
const block = (find: string, replace: string) => `<<<<<<< SEARCH\n${find}\n=======\n${replace}\n>>>>>>> REPLACE`;
const change = (...pairs: string[]) => `\`\`\`html-edit\n${pairs.join('\n')}\n\`\`\``;

describe('a page in an answer', () => {
  it('is a whole document, not a snippet of HTML', () => {
    expect(isWebPage(PAGE)).toBe(true);
    expect(isWebPage(`<!-- made here -->\n${PAGE}`)).toBe(true);
    expect(isWebPage('<div class="card">Hi</div>')).toBe(false);
    expect(isWebPage('<htmlish>')).toBe(false);
    expect(isWholePage(PAGE)).toBe(true);
    expect(isWholePage(PAGE.replace('</html>', ''))).toBe(false);
    expect(webPageTitle(PAGE)).toBe('Tide & Co');
    expect(webPageTitle('<html><body>No title</body></html>')).toBe('');
  });

  it('may have comments before it and after it', () => {
    const notes = '<!-- made here -->\n'.repeat(3);
    expect(isWebPage(`${notes}${PAGE}`)).toBe(true);
    expect(isWebPage(`${notes}<table></table>`)).toBe(false);
    expect(isWholePage(`${PAGE}\n${notes}`)).toBe(true);
    expect(isWholePage(`${PAGE}\n${notes}more`)).toBe(false);
    expect(isWholePage('--> </html -->')).toBe(false);
  });

  it('is found in an answer with Windows line ends', () => {
    const text = `Here:\n${asPageBlock(PAGE)}\nDone.`.replace(/\n/g, '\r\n');
    expect(lastPageIn(text)?.code).toBe(PAGE);
    expect(editPage(PAGE, change(block('<p>One</p>', '<p>1</p>')).replace(/\n/g, '\r\n'))).toContain('<p>1</p>');
  });

  it('keeps its end when it holds a line of ``` itself', () => {
    const notes = PAGE.replace('<p>One</p>', '<textarea>\n# Hello\n```\ncode\n````\n</textarea>');
    const text = `Here:\n${asPageBlock(notes)}\nDone.`;
    expect(lastPageIn(text)).toMatchObject({ code: notes, closed: true });
    expect(asPageBlock(PAGE).startsWith('```html\n')).toBe(true);
  });

  it('is not mistaken for code inside a line', () => {
    expect(fencesIn('```x```\nwords\n```js\n1\n```').map((f) => f.lang)).toEqual(['js']);
  });

  it('is the last one, whatever stands around it', () => {
    const text = `Here:\n${asPageBlock(PAGE.replace('Tide &amp;', 'Old &amp;'))}\n\nThen:\n\`\`\`js\n1\n\`\`\`\n${asPageBlock(PAGE)}\nDone.`;
    const page = lastPageIn(text)!;
    expect(webPageTitle(page.code)).toBe('Tide & Co');
    expect(page.closed).toBe(true);
    expect(replaceFence(text, page, 'X').endsWith('X\nDone.')).toBe(true);
    expect(lastPageIn('```html\n<b>only a snippet</b>\n```')).toBeNull();
  });

  it('may still be open, and shorter fences inside a longer one do not close it', () => {
    expect(lastPageIn('```html\n<!doctype html>\n<html><body>so far')).toMatchObject({ closed: false });
    expect(fencesIn('````html\n<!doctype html>\n```\nstill inside\n````').map((f) => f.closed)).toEqual([true]);
  });

  it('is only named in summaries and older history', () => {
    const text = `Built.\n${asPageBlock(PAGE)}\nAnd\n\`\`\`html-edit\n${block('One', '1')}\n\`\`\`\nBye`;
    expect(withoutPages(text)).toBe('Built.\n[Web page: Tide & Co]\nAnd\n[A change to the web page]\nBye');
    expect(withoutPages('No page here')).toBe('No page here');
  });
});

describe('a change to a page', () => {
  it('replaces exactly what it names, every pair of it', () => {
    const out = editPage(PAGE, `Bigger.\n${change(block('  <p>One</p>', '  <p>1</p>'), block('  <p>Two</p>', ''))}`)!;
    expect(out).toContain('<p>1</p>');
    expect(out).not.toContain('Two');
    expect(isWholePage(out)).toBe(true);
  });

  it('finds lines whose indentation was lost, and treats $& as plain text', () => {
    expect(editPage(PAGE, change(block('<h1>Tide</h1>\n<p>One</p>', '  <h1>$& $1</h1>')))).toContain('<h1>$& $1</h1>');
  });

  it('never changes a page half: a pair that fits nowhere, or twice, changes nothing', () => {
    expect(editPage(PAGE, change(block('<p>One</p>', '<p>1</p>'), block('<p>Nine</p>', '')))).toBeNull();
    expect(editPage(PAGE, change(block('<p>', '<p class="x">')))).toBeNull();
    expect(editPage(PAGE, change(block('p>\n', 'x')))).toBeNull();
    expect(editPage(PAGE, change('just words'))).toBeNull();
    expect(editPage(PAGE, change(block('', 'x')))).toBeNull();
    expect(editPage(PAGE, 'no change here')).toBeNull();
  });

  it('puts in every change of the answer, not only the last', () => {
    const text = `A blue title:\n\n${change(block('<h1>Tide</h1>', '<h1 class="blue">Tide</h1>'))}\n\nNew hours:\n\n${change(block('<p>Two</p>', '<p>Open 9 to 5</p>'))}\n\nDone.`;
    const out = editPage(PAGE, text)!;
    expect(out).toContain('class="blue"');
    expect(out).toContain('Open 9 to 5');
    expect(replaceEdits(text, 'THE PAGE')).toBe('A blue title:\n\nTHE PAGE\n\nNew hours:\n\nDone.');
    expect(replaceEdits(text, '')).toBe('A blue title:\n\nNew hours:\n\nDone.');
    expect(replaceEdits('No change.\n\n\nHere.', 'x')).toBe('No change.\n\n\nHere.');
    expect(editPage(PAGE, text.replace('<p>Two</p>', '<p>Nine</p>'))).toBeNull();
  });

  it('reads indented marks and an end without the word', () => {
    const loose = `  <<<<<<< SEARCH\n  <p>One</p>\n  =======\n  <p>1</p>\n  >>>>>>>\n${block('<p>Two</p>', '<p>2</p>')}`;
    const out = editPage(PAGE, change(loose))!;
    expect(out).toContain('<p>1</p>');
    expect(out).toContain('<p>2</p>');
    expect(out).not.toMatch(/[<>=]{5}/);
  });

  it.each([
    ['inside the second pair', `${block('<p>One</p>', '<p>1</p>')}\n<<<<<<< SEARCH\n<p>Two</p>\n=======\n<p>2`],
    ['before the words that replace', '<<<<<<< SEARCH\n<p>One</p>'],
    ['inside a mark', `${block('<p>One</p>', '<p>1</p>')}\n<<<`],
    ['with a mark left over', `${block('<p>One</p>', '<p>1</p>')}\n>>>>>>> REPLACE`],
    ['with a pair that never ends', `<<<<<<< SEARCH\n<p>One</p>\n=======\n<p>1</p>\n${block('<p>Two</p>', '<p>2</p>')}`]
  ])('that stops %s changes nothing', (_where, code) => {
    expect(editPage(PAGE, `\`\`\`html-edit\n${code}`)).toBeNull();
    expect(hasPageEdit(`\`\`\`html-edit\n${code}`)).toBe(true);
  });

  it('is still used when only its closing fence is missing', () => {
    expect(editPage(PAGE, `\`\`\`html-edit\n${block('<p>One</p>', '<p>1</p>')}\n`)).toContain('<p>1</p>');
  });

  it('may be fenced as html, and may be the whole page', () => {
    const asHtml = `\`\`\`html\n${block('<p>One</p>', '<p>1</p>')}\n\`\`\``;
    expect(hasPageEdit(asHtml)).toBe(true);
    expect(editPage(PAGE, asHtml)).toContain('<p>1</p>');
    expect(editPage(PAGE, change(PAGE.replace('One', 'New')))).toContain('<p>New</p>');
    expect(editPage(PAGE, change(PAGE.slice(0, -20)))).toBeNull();
    expect(hasPageEdit(asPageBlock(PAGE))).toBe(false);
    expect(hasPageEdit('```\n<<<<<<< HEAD\nmine\n=======\nyours\n>>>>>>> main\n```')).toBe(false);
  });
});

describe('the rest of a page that was cut off', () => {
  const at = PAGE.indexOf('<p>Two');
  const cut = `Here:\n\`\`\`html\n${PAGE.slice(0, at)}`;
  const whole = `Here:\n\`\`\`html\n${PAGE}\n\`\`\``;

  it('joins where it stopped', () => {
    expect(joinPageRest(cut, `${PAGE.slice(at)}\n\`\`\``)).toBe(whole);
  });

  it('leaves out a sentence, a new fence and the words that were repeated', () => {
    expect(joinPageRest(cut, `Continuing:\n\`\`\`html\n${PAGE.slice(at)}\n\`\`\``)).toBe(whole);
    expect(joinPageRest(cut, `${PAGE.slice(at - 20)}\n\`\`\``)).toBe(whole);
  });

  it('takes the new page when the model started over', () => {
    expect(joinPageRest(cut, `\`\`\`html\n${PAGE}\n\`\`\``)).toBe(whole);
    expect(joinPageRest(cut, `${PAGE}\n\`\`\``)).toBe(whole);
    expect(joinPageRest(cut, `I start over, with <canvas> this time:\n\n\`\`\`html\n${PAGE}\n\`\`\``)).toBe(whole);
  });

  it('keeps the longer fence of a page that was started over', () => {
    const notes = PAGE.replace('One', '\n```\nmine\n```\n');
    expect(lastPageIn(joinPageRest(cut, asPageBlock(notes)))?.code).toBe(notes);
  });

  it('does not take the closing fence for a new one', () => {
    expect(joinPageRest(whole.slice(0, -5), '>\n```\n\nEnjoy.')).toBe(`${whole}\n\nEnjoy.`);
  });
});

describe('the scripts of a page', () => {
  it('are those a browser runs, with their own attributes', () => {
    const html = `<!-- <script src="old.js"></script> --><textarea><script src="sample.js"></script></textarea>
<script type="application/json">{"a":1}</script><script type="importmap">{}</script>
<script data-src="x.js" type="module">one</script><SCRIPT SRC='https://a.example/b.js?x=1>0' defer></SCRIPT>
<script>two = "<!-- <script>";</script ><script>never closed</html>`;
    expect(pageScripts(html)).toEqual([
      { module: true, src: '', code: 'one', closed: true },
      { module: false, src: 'https://a.example/b.js?x=1>0', code: '', closed: true },
      { module: false, src: '', code: 'two = "<!-- <script>";', closed: true },
      { module: false, src: '', code: 'never closed</html>', closed: false }
    ]);
  });

  it('lose their imports line for line', () => {
    const code = `import * as THREE from 'three';\nimport {\n  A,\n  B\n} from "three";import 'side';\nconst words = "import 'nothing' from here"; // import x from "y"\nconst more = await import('later');`;
    expect(importsIn(`<script type="module">${code}</script>`)).toEqual(['three', 'side', 'later']);
    const rest = withoutImports(code);
    expect(rest.split('\n')).toHaveLength(code.split('\n').length);
    expect(rest).not.toContain('three');
    expect(rest).toContain(`const words = "import 'nothing' from here"; // import x from "y"`);
  });
});

describe('text made to be slow', () => {
  const SIZE = 200_000;
  const fill = (piece: string, size = SIZE) => piece.repeat(Math.ceil(size / piece.length)).slice(0, size);
  /** The best of three: another program on the machine is not what is measured. */
  const took = (run: () => unknown): number =>
    Math.min(...[1, 2, 3].map(() => {
      const from = performance.now();
      run();
      return performance.now() - from;
    }));
  const PIECES = [
    '<!-- a -->\n', '<!--', '--><!--', '</html>', '</html><!-- ', '<title>', '<title', '<script>', '<script ', '<script "', '<script></script>', '<script src="', 'import ', 'import a ',
    ';import {', 'import from ', '`', '```', '```\n', '```html\n', '```html-edit\n', '~~~\n', '<<<<<<< SEARCH\n', `${block('a', 'b')}\n`, '=======\n', '\n', ' ', 'a'
  ];

  it('a long line of fence marks with an unusual line end in it is read in one go', () => {
    for (const mark of ['~', '`']) expect(took(() => fencesIn(`${fill(mark)}\u2028`))).toBeLessThan(200);
  });

  it.each([
    ['isWebPage', (x: string) => isWebPage(x)],
    ['isWholePage', (x: string) => [isWholePage(`${x}-->`), isWholePage(`</html>${x}`)]],
    ['webPageTitle', webPageTitle],
    ['pageScripts', pageScripts],
    ['importsIn', (x: string) => importsIn(`<script type="module">${x}</script>`)],
    ['withoutImports', withoutImports],
    ['fencesIn', fencesIn],
    ['lastPageIn', lastPageIn],
    ['withoutPages', withoutPages],
    ['asPageBlock', asPageBlock],
    ['hasPageEdit', hasPageEdit],
    ['replaceEdits', (x: string) => replaceEdits(x, 'y')],
    ['editPage', (x: string) => editPage(`<html>\n${x}`, `\`\`\`html-edit\n${x}`)],
    ['joinPageRest', (x: string) => joinPageRest(`\`\`\`html\n<html>${x}`, x)]
  ] as [string, (x: string) => unknown][])('%s reads 200 KB of anything in under 200 ms', (_name, read) => {
    for (const piece of PIECES) expect([piece, took(() => read(fill(piece))) < 200]).toEqual([piece, true]);
  });

  it.each([
    ['one long line', fill('a'), `${fill('a', 50_000)}b${fill('a', 50_000)}`],
    ['the same line again and again', fill('a\n'), `${fill('  a\n', 50_000)}b\n${fill('a\n', 50_000)}`]
  ])('a change to %s is looked up in one go', (_what, html, find) => {
    expect(took(() => editPage(`<html>\n${html}`, change(block(find, 'x'))))).toBeLessThan(200);
  });

  it('more changes than a person asks for are a new page', () => {
    const many = Array.from({ length: 61 }, (_, i) => `<p>${i}</p>`);
    const html = `<html>\n${many.join('\n')}\n</html>`;
    expect(editPage(html, change(...many.slice(1).map((l) => block(l, 'x'))))).toContain('<p>0</p>');
    expect(editPage(html, change(...many.map((l) => block(l, 'x'))))).toBeNull();
  });
});
