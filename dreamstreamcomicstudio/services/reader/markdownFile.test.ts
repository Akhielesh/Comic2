// @vitest-environment node
// A Markdown file on its way to blocks: where a long one is cut, and that nobody notices.
import { describe, expect, it } from 'vitest';
import { READ_CAPS } from '../../packages/platform-read/src/caps';
import { allLines } from '../../packages/platform-read/src/words.testkit';
import { markdownBlocks } from './markdownBlocks';
import { markdownPage, markdownPieces } from './markdownPage';
import { loadMarkdown } from './markdownParser';

const read = (words: string) => markdownBlocks(new TextEncoder().encode(words), READ_CAPS);
const rows = (n: number, more = ''): string => Array.from({ length: n }, (_, i) => `| ${i} | level *${i}* | ${more} |\n`).join('');
const TOP = '| No. | What | Where |\n| ---: | :--- | --- |\n';

describe('a long Markdown file', () => {
  it('is cut between two rows of a table, and the table is one again', () => {
    const words = `# Levels\n\n${TOP}${rows(2_000)}\nAfter it.\n\n${TOP}| a | b | c |\n`;
    const pieces = markdownPieces(words);
    expect(pieces.length).toBeGreaterThan(3);
    expect(pieces.map((p) => p.text).join('')).toBe(words);
    expect(pieces[1].head).toBe(TOP);
    const { pages } = read(words);
    const tables = pages.chapters[0].blocks.filter((b) => b.as === 'table');
    expect(tables.map((t) => (t.as === 'table' ? t.rows.length : 0))).toEqual([2_001, 2]);
    const last = tables[0].as === 'table' ? tables[0].rows[2_000] : undefined;
    expect(JSON.stringify(last?.cells.map((c) => c.blocks.map((b) => ('runs' in b ? b.runs : []))))).toBe('[[[{"text":"1999"}]],[[{"text":"level "},{"text":"1999","italic":true}]],[]]');
    expect(allLines(pages).at(0)).toBe('h1: Levels');
    expect(allLines(pages)).toContain('p: After it.');
  });
  it('finds what is written down in another piece, also from inside a table', () => {
    const words = `${TOP}${rows(900, '[tides][t]')}\nA note.[^1]\n\n${'Some words.\n\n'.repeat(9_000)}[t]: https://tides.example/\n[^1]: By hand.\n`;
    const { pages } = read(words);
    const [table] = pages.chapters[0].blocks;
    expect(table.as === 'table' && table.rows.length).toBe(901);
    expect(JSON.stringify(table).split('https://tides.example/').length - 1).toBe(900);
    expect(Object.keys(pages.notes)).toHaveLength(1);
  });
  it('leaves the rows of a table that is only shown as code where they are', () => {
    const words = `\`\`\`\n${TOP}${rows(1_500)}\`\`\`\n\nEnd.\n`;
    expect(markdownPieces(words)).toHaveLength(1);
    expect(read(words).pages.chapters[0].blocks.map((b) => b.as)).toEqual(['code', 'text']);
  });
  it('takes a time that grows with it, not with its square', () => {
    const from = performance.now();
    expect(markdownPage(`${TOP}${rows(12_000)}`).split('<tr>').length).toBe(12_002);
    // In one piece this took well over a minute.
    expect(performance.now() - from).toBeLessThan(30_000);
  });
});

it('the parser knows its letters where there is no page to ask', async () => {
  // What a bundle for the browser takes in: it makes an element while it loads.
  const browsers = '../../node_modules/decode-named-character-reference/index.dom.js';
  const { decodeNamedCharacterReference: letter } = (await loadMarkdown(() => import(/* @vite-ignore */ browsers))) as { decodeNamedCharacterReference(name: string): string | false };
  expect(['eacute', 'amp', 'nbsp', 'rarr', 'nothing', 'notit'].map(letter)).toEqual(['é', '&', '\u00a0', '→', false, false]);
  expect(typeof document).toBe('undefined');
});
