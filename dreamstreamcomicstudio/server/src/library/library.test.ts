// @vitest-environment node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { FILE_KINDS } from '../../../shared/library/fileKinds.js';
import { LIBRARY_COVER_MAX_BYTES, LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES, LIBRARY_MAX_TAGS, LIBRARY_TEXT_LIMITS } from '../../../shared/library/limits.js';
import { NotKept } from './fetchFile.js';
import { libraryLimitBytes, libraryMaxFileBytes, LIBRARY_BUCKET } from './limits.js';
import { robotsAllow, robotsRules, siteAllowsPrograms } from './robots.js';
import { docOf, type FullRow } from './rows.js';
import { inTurn } from './save.js';
import { receiveFile, withTempDir } from './tempFile.js';
import { __setNetForTests } from '../ai/tools/safeNet.js';

const SQL = readFileSync(new URL('../../sql/chat_library_files.sql', import.meta.url), 'utf8');

describe('the numbers agree with the database', () => {
  it('has the same bucket, file ceiling and kinds', () => {
    expect(SQL).toContain(`'${LIBRARY_BUCKET}', '${LIBRARY_BUCKET}', false, ${LIBRARY_MAX_FILE_BYTES}`);
    const kinds = /check \(kind in \(([^)]+)\)/.exec(SQL)![1].match(/[a-z]+/g)!;
    expect(kinds.sort()).toEqual(Object.keys(FILE_KINDS).sort());
    for (const { mime, shrinks } of Object.values(FILE_KINDS)) if (shrinks !== 'words') expect(SQL).toContain(`'${mime}'`);
    expect(LIBRARY_COVER_MAX_BYTES).toBeLessThan(LIBRARY_MAX_FILE_BYTES);
  });
  it('has the same lengths', () => {
    const max = (column: string) => Number(new RegExp(`\\b${column}\\b[^\\n]*?(?:<=|and) (\\d+)`).exec(SQL)?.[1]);
    expect({ title: max('title'), author: max('author'), highlight: max('body'), note: max('note'), at: max('place_at'), label: max('place_label'), language: max('language'), licence: max('licence_words'), source: max('licence_source') }).toEqual({
      title: LIBRARY_TEXT_LIMITS.title,
      author: LIBRARY_TEXT_LIMITS.author,
      highlight: LIBRARY_TEXT_LIMITS.highlight,
      note: LIBRARY_TEXT_LIMITS.note,
      at: LIBRARY_TEXT_LIMITS.at,
      label: LIBRARY_TEXT_LIMITS.label,
      language: LIBRARY_TEXT_LIMITS.language,
      licence: LIBRARY_TEXT_LIMITS.licence,
      source: LIBRARY_TEXT_LIMITS.source
    });
    expect(SQL).toContain(`cardinality(tags) <= ${LIBRARY_MAX_TAGS}`);
  });
  it('writes and reads only columns that exist', () => {
    const table = (name: string) => new RegExp(`create table if not exists public\\.${name} \\(([\\s\\S]*?)\\n\\);`).exec(SQL)![1];
    const columns = (name: string) => [...table(name).matchAll(/^ {2}([a-z_]+) (?:uuid|text|bigint|integer|boolean|real|smallint|jsonb|timestamptz)/gm)].map((m) => m[1]);
    const rows = readFileSync(new URL('./rows.ts', import.meta.url), 'utf8');
    const fields = (name: string) => [...new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`).exec(rows)![1].matchAll(/^ {2}([a-z_]+)[?]?:/gm)].map((m) => m[1]);
    expect(fields('ItemRow').sort()).toEqual(columns('chat_library_items').filter((c) => c !== 'owner_id').sort());
    expect(fields('MarkRow').sort()).toEqual(columns('chat_library_highlights').filter((c) => c !== 'owner_id' && c !== 'item_id').sort());
  });
});

describe('limits from the environment', () => {
  it('defaults, takes a change, and never goes past the bucket or a person\'s room', () => {
    expect([libraryLimitBytes(), libraryMaxFileBytes()]).toEqual([LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES]);
    vi.stubEnv('LIBRARY_LIMIT_MB', '20');
    vi.stubEnv('LIBRARY_FILE_LIMIT_MB', '900');
    expect([libraryLimitBytes(), libraryMaxFileBytes()]).toEqual([20 * 1024 * 1024, 20 * 1024 * 1024]);
    vi.stubEnv('LIBRARY_LIMIT_MB', 'lots');
    vi.stubEnv('LIBRARY_FILE_LIMIT_MB', '-1');
    expect([libraryLimitBytes(), libraryMaxFileBytes()]).toEqual([LIBRARY_LIMIT_BYTES, LIBRARY_MAX_FILE_BYTES]);
    vi.unstubAllEnvs();
  });
});

describe('robots.txt', () => {
  const allow = (text: string, path: string) => robotsAllow(robotsRules(text), path);
  it('follows the group for everyone, and the longest rule', () => {
    const text = 'User-agent: *\nDisallow: /files/ # not here\nAllow: /files/open/\nDisallow: /*.epub$';
    expect(allow(text, '/about')).toBe(true);
    expect(allow(text, '/files/a.pdf')).toBe(false);
    expect(allow(text, '/files/open/a.pdf')).toBe(true);
    expect(allow(text, '/x/a.epub')).toBe(false);
    expect(allow(text, '/x/a.epub?download=1')).toBe(true);
  });
  it('a group that names the app speaks for it alone', () => {
    const text = 'User-agent: *\nDisallow: /\n\nUser-agent: otherbot\nUser-agent: DreamStreamComicStudio\nDisallow: /private\n';
    expect(allow(text, '/a.pdf')).toBe(true);
    expect(allow(text, '/private/a.pdf')).toBe(false);
  });
  it('an empty rule forbids nothing, and a hostile one takes no time', () => {
    expect(allow('User-agent: *\nDisallow:', '/a')).toBe(true);
    const started = performance.now();
    expect(allow(`User-agent: *\nDisallow: /${'*a'.repeat(500)}$`, `/${'a'.repeat(2000)}b`)).toBe(true);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('what never ends', () => {
  it('a file that stops arriving is let go; one that is only slow is not', async () => {
    await withTempDir(async (dir) => {
      const stuck = new Readable({ read: () => undefined });
      stuck.push('a little');
      await expect(receiveFile(stuck, path.join(dir, 'a'), 1000, undefined, 60)).rejects.toThrow();
      expect(stuck.destroyed).toBe(true);
      const slow = Readable.from((async function* () {
        for (let i = 0; i < 8; i += 1) {
          await new Promise((ok) => setTimeout(ok, 25));
          yield Buffer.from('abcd');
        }
      })());
      expect((await receiveFile(slow, path.join(dir, 'b'), 1000, undefined, 150)).bytes).toBe(32);
    });
  });
  it('a site that never answers for its robots.txt is not waited for', async () => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    const limits: number[] = [];
    const spy = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => (limits.push(ms), real(Math.min(ms, 50))));
    const restore = __setNetForTests({
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: (_url, init) => new Promise((_ok, no) => init?.signal?.addEventListener('abort', () => no(new Error('stopped'))))
    });
    await expect(siteAllowsPrograms('https://slow.example.org/a.pdf')).resolves.toBe(false);
    expect(limits).toContain(5000);
    restore();
    spy.mockRestore();
  });
});

describe('turns', () => {
  it('runs two at a time, queues a few, and turns the rest away', async () => {
    let running = 0;
    let most = 0;
    const open: (() => void)[] = [];
    const work = () =>
      inTurn(async () => {
        running += 1;
        most = Math.max(most, running);
        await new Promise<void>((ok) => open.push(ok));
        running -= 1;
      });
    const all = Array.from({ length: 10 }, work);
    await expect(work()).rejects.toThrow(NotKept);
    while (open.length || running) {
      open.shift()?.();
      await new Promise((ok) => setImmediate(ok));
    }
    await Promise.all(all);
    expect(most).toBe(2);
    await expect(inTurn(async () => 'free again')).resolves.toBe('free again');
  });
});

describe('a row as an item', () => {
  it('leaves out what is not known', () => {
    const row = { id: 'i', kept: 'link', shelf: 'book', title: 'T', compression: 'none', tags: [], added_by: 'auto', connected: false, page_url: 'https://a.example/x', created_at: '2026-01-02T00:00:00Z', updated_at: '2026-01-02T00:00:00Z' };
    expect(docOf(row as unknown as FullRow)).toEqual({ id: 'i', kept: 'link', shelf: 'book', title: 'T', compression: 'none', tags: [], addedBy: 'auto', pageUrl: 'https://a.example/x', highlights: [], createdAt: Date.UTC(2026, 0, 2), updatedAt: Date.UTC(2026, 0, 2) });
  });
});
