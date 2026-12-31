// @vitest-environment jsdom
// The words in a file, the passages that fit a question, and what an answer found.
import { describe, expect, it } from 'vitest';
import { findsOf } from './candidates';
import { decodeWords } from '../../packages/platform-read/src/decode';
import { extractWords } from './extractors/words';
import { indexPassages, matchWords, passageKey, pickPassages } from './passages';
import { canExtractText, extractFrom, registerTextExtractor } from './text';

const file = (text: string | Uint8Array) => ({ arrayBuffer: async () => (typeof text === 'string' ? new TextEncoder().encode(text) : text).buffer }) as unknown as Blob;
const read = (kind: 'md' | 'txt' | 'csv', text: string) => extractWords(file(text), { title: 't', kind });
/** The way the library reads any file: by the extractor of its kind. */
const open = (kind: 'html' | 'rtf', text: string) => extractFrom(file(text), { title: 't', kind });

describe('text by its sections', () => {
  it('Markdown follows its headings, and not the ones inside code', async () => {
    const out = await read('md', '# Tides\n\nWhy they come.\n\n## The *moon*\n\nIt pulls.\n\n```\n# not a heading\n```\n\n## The sun\n\nIt pulls too.');
    expect(out.outline).toEqual([
      { title: 'Tides', at: 'c:0', depth: 0 },
      { title: 'The moon', at: 'c:25', depth: 1 },
      { title: 'The sun', at: expect.any(String), depth: 1 }
    ]);
    expect(out.sections.map((s) => s.label)).toEqual(['Tides', 'The moon', 'The sun']);
    expect(out.sections[1].text).toContain('# not a heading');
    expect(out.total).toBe(3);
  });
  it('a long text without headings is cut at paragraphs near a page, and nothing is lost', async () => {
    const words = Array.from({ length: 60 }, (_, i) => `Paragraph ${i} ${'water '.repeat(40)}`.trim()).join('\n\n');
    const out = await read('txt', words);
    expect(out.sections.length).toBeGreaterThan(3);
    expect(out.sections.every((s) => s.text.length <= 3000 && s.text.startsWith('Paragraph'))).toBe(true);
    expect(out.sections.map((s) => s.text).join('\n\n')).toBe(words);
    expect(out.sections[1]).toMatchObject({ index: 1, label: 'Part 2' });
  });
  it('gives only the range asked for, and says how many there are', async () => {
    const out = await extractWords(file('# A\n\na\n\n# B\n\nb\n\n# C\n\nc'), { title: 't', kind: 'md' }, { from: 1, to: 1 });
    expect(out.sections.map((s) => s.label)).toEqual(['B']);
    expect(out.total).toBe(3);
  });
  it('a saved page gives its article: no scripts, menus or forms', async () => {
    const out = await open('html', '<html lang="en"><head><title>Low water</title></head><body><nav>Home</nav><article><h1>Low water</h1><p>The sea<br>goes out.</p><script>steal()</script><h2>When</h2><p>Twice a <b>day</b>.</p>' + `<p>${'The sand dries in the wind. '.repeat(9)}</p>` + '</article><footer>Terms</footer></body></html>');
    expect(out).toMatchObject({ title: 'Low water', language: 'en', outline: [{ title: 'Low water', depth: 0 }, { title: 'When', depth: 1 }] });
    const all = out.sections.map((s) => s.text).join('\n');
    expect(all).toContain('Twice a day.');
    expect(all).not.toMatch(/Home|Terms|steal/);
  });
  it('reads chapters in plain text, rich text, and old encodings', async () => {
    expect((await read('txt', 'CHAPTER I\n\nIt began.\n\nChapter 2: The road\n\nIt went on.')).outline.map((o) => o.title)).toEqual(['CHAPTER I', 'Chapter 2: The road']);
    expect((await open('rtf', "{\\rtf1\\ansi{\\fonttbl{\\f0 Times;}}{\\*\\generator x;}\\f0 Caf\\'e9 \\u8212? open\\par{\\b Bold} words\\{ok\\}}")).sections.map((s) => s.text).join('\n\n')).toBe('Caf\u00e9 \u2014 open\n\nBold words{ok}');
    expect(decodeWords(Uint8Array.of(0x63, 0x61, 0x66, 0xe9)).text).toBe('caf\u00e9');
    expect(decodeWords(Uint8Array.of(0xff, 0xfe, 0x68, 0, 0x69, 0)).text).toContain('hi');
  });
  it('tells two headings of the same name apart by what they stand under', async () => {
    const out = await extractWords(file(new TextEncoder().encode('# A\n\nx\n\n## Costs\n\n1\n\n# B\n\ny\n\n## Costs\n\n2\n')), { title: 't', kind: 'md' });
    expect(out.sections.map((s) => s.label)).toEqual(['A', 'Costs (A)', 'B', 'Costs (B)']);
  });
  it('reads the letters of other languages as the reader does, says when they were guessed, and as somebody chose', async () => {
    // "Договор аренды квартиры …" as Windows writes it.
    const russian = 'Договор аренды квартиры. Срок договора один год, плата вносится первого числа каждого месяца.';
    const bytes = Uint8Array.from([...russian], (c) => (c === 'ё' ? 0xb8 : c >= '\u0410' ? c.charCodeAt(0) - 0x410 + 0xc0 : c.charCodeAt(0)));
    const out = await extractWords(file(bytes), { title: 't', kind: 'txt' });
    expect(out.sections[0].text).toBe(russian);
    expect(out.guessed).toBe('Cyrillic (Windows)');
    const greek = await extractWords(file(bytes), { title: 't', kind: 'txt', readAs: { encoding: 'windows-1253' } });
    expect(greek.sections[0].text).not.toBe(russian);
    expect(greek.guessed).toBeUndefined();
    // One damaged letter does not turn the others into signs.
    const damaged = new TextEncoder().encode(`${'Größe über alles. '.repeat(20)}x`);
    damaged[damaged.length - 1] = 0xff;
    expect((await extractWords(file(damaged), { title: 't', kind: 'txt' })).sections[0].text).toContain('Größe über alles.');
  });
});

describe('long documents open at once', () => {
  const timed = async <T,>(work: () => Promise<T>) => {
    const from = performance.now();
    const out = await work();
    return { out, ms: performance.now() - from };
  };
  it('a table of many rows, and no empty line in it', async () => {
    const row = 'high water,low water,springs and neaps\n';
    const { out, ms } = await timed(() => read('csv', row.repeat(200_000)));
    expect(out.sections.map((s) => `${s.text}\n`).join('')).toBe(row.repeat(200_000));
    expect(ms).toBeLessThan(2500);
  });
  it('a novel kept as a web page, in about the time the browser takes to parse it', async () => {
    const page = `<html><body>${`<p>${'The tide went out over the grey sand. '.repeat(7)}</p>\n`.repeat(8_000)}</body></html>`;
    const parse = await timed(async () => new DOMParser().parseFromString(page, 'text/html'));
    const { out, ms } = await timed(() => open('html', page));
    expect(out.sections.length).toBeGreaterThan(500);
    expect(ms).toBeLessThan(parse.ms * 3 + 1500);
  }, 60_000);
  it('a heading with a long gap in it, and one of nothing but marks', async () => {
    const { out, ms } = await timed(() => read('md', `# a${' '.repeat(60_000)}b\n\nwords\n\n# ${'['.repeat(60_000)}\n\nmore\n\n## Tides ##\n\nlast`));
    expect(out.outline.at(-1)).toMatchObject({ title: 'Tides', depth: 1 });
    expect(ms).toBeLessThan(1000);
  });
});

describe('formats join by registering', () => {
  it('a reader brings its own, and can take it back', async () => {
    expect(canExtractText('md')).toBe(true);
    // Every kind of the library has a reader now; a name that is no kind has none.
    expect(canExtractText('xlsx')).toBe(true);
    expect(canExtractText(undefined)).toBe(false);
    await expect(extractFrom(file('x'), { title: 't', kind: 'nothing' as never })).rejects.toThrow('cannot be read yet');
    const undo = registerTextExtractor(['xlsx'], async () => async () => ({ sections: [{ index: 0, label: 'Sheet 1', at: 's:1', text: 'hello' }], total: 1, outline: [] }));
    expect((await extractFrom(file('x'), { title: 't', kind: 'xlsx' })).sections[0].label).toBe('Sheet 1');
    undo();
    expect((await extractFrom(file('x,y'), { title: 't', kind: 'csv' })).sections[0].at).toMatch(/^x:/);
  });
});

describe('the passages that fit', () => {
  const sections = [
    { index: 0, label: 'Opening', at: 'c:0', text: 'This book is about the sea and the people beside it.' },
    { index: 1, label: 'Tides', at: 'c:100', text: 'The moon pulls the water, and the water rises twice a day.' },
    { index: 2, label: 'Boats', at: 'c:200', text: 'A keel keeps a boat upright in the wind.' },
    { index: 3, label: 'Harbours', at: 'c:300', text: 'Harbours silt up when the tides are weak.' }
  ];
  const index = indexPassages({ sections });
  it('finds them by their words, whatever the ending or accent', () => {
    expect(matchWords('What are the Tides?')).toEqual(['tide']);
    expect(matchWords('naïve café')).toEqual(['naive', 'cafe']);
    expect(pickPassages(index, 'why does the moon cause tides?', 2000).map((p) => p.label)).toEqual(['Tides', 'Harbours']);
    expect(pickPassages(index, 'how does a keel work', 2000).map((p) => p.label)).toEqual(['Boats']);
  });
  it('with nothing to go on, starts at the beginning, or brings nothing', () => {
    expect(pickPassages(index, '', 80).map((p) => p.label)).toEqual(['Opening']);
    expect(pickPassages(index, 'quantum gravity', 80).map((p) => p.label)).toEqual(['Opening']);
    expect(pickPassages(index, 'quantum gravity', 2000, { opening: false })).toEqual([]);
  });
  it('stays in its budget and never gives the same one twice', () => {
    const long = indexPassages({ sections: [{ label: 'L', at: 'c:0', text: Array.from({ length: 30 }, (_, i) => `Tide ${i}. ${'salt '.repeat(100)}`).join('\n\n') }] });
    const first = pickPassages(long, 'tide', 2000);
    expect(first.reduce((n, p) => n + p.text.length, 0)).toBeLessThanOrEqual(2000);
    const small = pickPassages(long, 'tide', 300);
    expect(small.reduce((n, p) => n + p.text.length, 0), 'also when the best one alone is too long').toBeLessThanOrEqual(300);
    const again = pickPassages(long, 'tide', 2000, { skip: new Set(first.map(passageKey)) });
    expect(again.some((p) => first.some((f) => f.text === p.text))).toBe(false);
  });
  it('works in a script without spaces', () => {
    const jp = indexPassages({ sections: [{ label: '一', at: 'c:0', text: '月は水を引く。' }, { label: '二', at: 'c:9', text: '船は風で進む。' }] });
    expect(pickPassages(jp, '月', 100).map((p) => p.label)).toEqual(['一']);
  });
});

describe('what an answer found', () => {
  it('takes what tools returned: cards with a licence, and citations of a known free source', () => {
    const finds = findsOf({
      artifacts: [
        { type: 'document', data: { resources: [{ url: 'https://books.example.org/t.pdf', title: 'Tides', licence: { basis: 'open-licence', words: 'CC BY 4.0' }, sizeBytes: 10 }, { url: 'nope', title: 'x' }, null] } },
        { type: 'weather', data: null }
      ],
      citations: [{ title: '[2101.00001] A paper | arXiv', url: 'https://arxiv.org/abs/2101.00001' }, { title: 'Again', url: 'https://arxiv.org/pdf/2101.00001' }, { title: 'A shop', url: 'https://shop.example.com/book' }, {}]
    });
    expect(finds.map((f) => [f.title, f.url, f.licence?.basis])).toEqual([
      ['Tides', 'https://books.example.org/t.pdf', 'open-licence'],
      ['A paper', 'https://arxiv.org/pdf/2101.00001', 'publisher-free']
    ]);
  });
});
