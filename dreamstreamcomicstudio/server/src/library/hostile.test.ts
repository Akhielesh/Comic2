// @vitest-environment node
// Files and pages made to keep one shared server busy. Each is small; each must be told apart at once.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import { sniffKind } from '../../../shared/library/fileKinds.js';
import { __setNetForTests } from '../ai/tools/safeNet.js';
import { epubFacts } from './epubFacts.js';
import { fetchFile } from './fetchFile.js';
import { withTempDir } from './tempFile.js';
import { zipEntries } from './zipFile.js';

const timed = async <T>(work: () => T | Promise<T>): Promise<{ out: T; ms: number }> => {
  const from = performance.now();
  const out = await work();
  return { out, ms: performance.now() - from };
};
const facts = (opf: string) =>
  withTempDir(async (dir) => {
    const zip = new JSZip().file('mimetype', 'application/epub+zip').file('META-INF/container.xml', '<rootfile full-path="c.opf"/>').file('c.opf', opf);
    const at = path.join(dir, 'b.epub');
    await writeFile(at, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
    const entries = (await zipEntries(at))!;
    return timed(() => epubFacts(at, entries));
  });

describe('what a file is', () => {
  it('looks past any number of comments at once', async () => {
    const comments = '<!-- a -->\n'.repeat(200);
    const text = await timed(() => sniffKind(Buffer.from(`${comments}my notes`), 'a.txt'));
    expect(text).toMatchObject({ out: 'txt' });
    expect(text.ms).toBeLessThan(200);
    expect(sniffKind(Buffer.from(`<?xml version="1.0"?>\n${comments}<!DOCTYPE html>`), 'a.txt')).toBe('html');
    expect(sniffKind(Buffer.from('<!-- never closed <html>'), 'a.txt')).toBe('txt');
  });
});

describe("a book's own description", () => {
  it.each([
    ['items', '<item '],
    ['meta', '<meta '],
    ['titles', '<dc:title>'],
    ['open marks in a title', `<dc:title>${'<'.repeat(100)}`],
    ['whole items', '<item a="b"/>']
  ])('is read in no time when it is nothing but %s', async (_what, piece) => {
    const { ms } = await facts(piece.repeat(Math.ceil((1.9 * 1024 * 1024) / piece.length)));
    expect(ms).toBeLessThan(1500);
  });
  it('still gives the title, everyone who wrote it, and drops what a database cannot hold', async () => {
    const { out } = await facts('<package><dc:title id="t"><![CDATA[Tides & <i>Lamps</i>]]></dc:title><dc:creator>A</dc:creator><creator>B &amp; C</creator><dc:language>en</dc:language></package>');
    expect(out).toEqual({ title: 'Tides & Lamps', author: 'A, B & C', language: 'en' });
  });
});

describe('a saved page', () => {
  let restore = (): void => undefined;
  afterEach(() => restore());
  it('is checked for a sign-in in no time, wherever the form stands', async () => {
    let page = '';
    restore = __setNetForTests({ resolve: async () => [{ address: '93.184.216.34', family: 4 }], transport: async () => new Response(page, { headers: { 'content-type': 'text/html' } }) });
    const save = () => withTempDir((dir) => timed(() => fetchFile({ url: 'https://a.example.org/p.html', maxBytes: 1e7, dir }).then((f) => f.kind as string, (e: { why: string }) => e.why)));
    page = `<html>${'<input type'.repeat(50_000)}`;
    const { out, ms } = await save();
    expect(out).toBe('html');
    expect(ms).toBeLessThan(1500);
    page = `<html>${'<p>words</p>'.repeat(20_000)}<input class="x" type="password">`;
    expect((await save()).out).toBe('refused');
  });
});
