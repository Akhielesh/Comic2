// @vitest-environment node
// The library route end to end, over HTTP: real parsing, real files on disk, a fake database and storage, and a web that
// never leaves the test.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { gunzipSync } from 'node:zlib';
import express from 'express';
import JSZip from 'jszip';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc } from '../../../shared/library/types.js';
import { createFakeLibraryDb } from '../library/fakeLibraryDb.js';
import type { DeletionDeps, DeletionRow } from '../services/accountDeletion.js';

const box = vi.hoisted(() => ({ enabled: true, client: null as unknown, hits: new Map<string, number>() }));
// Limits count per test, not per file.
vi.mock('../middleware/rateLimitStore.js', () => ({
  getRateLimitStore: () => ({
    hit: async (key: string, windowMs: number) => {
      const count = (box.hits.get(key) ?? 0) + 1;
      box.hits.set(key, count);
      return { count, resetAt: Date.now() + windowMs };
    }
  })
}));
vi.mock('../services/supabase.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/supabase.js')>()),
  getSupabaseCapabilityStatus: () => ({ storagePersistenceEnabled: box.enabled }),
  getSupabaseAdmin: () => box.client
}));

const { libraryRouter } = await import('./library.js');
const { __setNetForTests } = await import('../ai/tools/safeNet.js');
const { __forgetRobotsForTests } = await import('../library/robots.js');
const { defaultDeps, purgeAccount } = await import('../services/accountDeletion.js');

const ANN = '00000000-0000-4000-8000-0000000000a1';
const BEN = '00000000-0000-4000-8000-0000000000b2';
const MB = 1024 * 1024;

/** A place for temporary files that no other run on this machine writes to. */
const TMP = mkdtempSync(path.join(os.tmpdir(), 'shelf-test-'));
const onDisk = (): string[] => readdirSync(TMP);

let db: ReturnType<typeof createFakeLibraryDb>;
let user: string | null = ANN;
let server: Server;
let base = '';
let web: Record<string, () => Response>;
let asked: { url: string; headers: Headers }[];
let restoreNet: () => void;

beforeAll(async () => {
  const app = express();
  app.use(express.json({ limit: '10mb' }));
  app.use((req, _res, next) => {
    if (user) req.user = { id: user } as never;
    next();
  });
  app.use('/api/library', libraryRouter);
  server = app.listen(0);
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/library`;
});
afterAll(async () => {
  await new Promise((ok) => server.close(ok));
  rmSync(TMP, { recursive: true, force: true });
});

beforeEach(() => {
  vi.stubEnv('TMPDIR', TMP);
  db = createFakeLibraryDb();
  box.client = db.client;
  box.enabled = true;
  user = ANN;
  web = {};
  asked = [];
  __forgetRobotsForTests();
  box.hits.clear();
  restoreNet = __setNetForTests({
    resolve: async (host) => [{ address: host.startsWith('inside.') ? '10.0.0.5' : '93.184.216.34', family: 4 }],
    transport: async (url, init) => {
      asked.push({ url, headers: new Headers(init?.headers) });
      return (web[url] ?? (() => new Response('nothing here', { status: 404 })))();
    }
  });
});
afterEach(() => {
  restoreNet();
  vi.unstubAllEnvs();
  expect(onDisk(), 'no temporary file is left behind').toEqual([]);
});

const json = async (path: string, init: { method?: string; body?: unknown } = {}) => {
  const res = await fetch(`${base}${path}`, { method: init.method ?? (init.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json' }, ...(init.body ? { body: JSON.stringify(init.body) } : {}) });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
};
const upload = async (bytes: Buffer, about: Record<string, unknown>) => {
  const res = await fetch(`${base}/files`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream', 'X-Library-File': Buffer.from(JSON.stringify(about)).toString('base64url') },
    body: new Uint8Array(bytes)
  });
  return { status: res.status, body: (await res.json()) as any };
};
const list = async (): Promise<{ items: LibraryDoc[]; usage: { usedBytes: number; heldBytes: number; count: number } }> => (await json('/')).body;

/** Bytes that do not pack, the same ones every run: what is inside a real PDF. */
const DENSE = Buffer.concat(Array.from({ length: 125 }, (_, i) => createHash('sha256').update(`${i}`).digest()));
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), DENSE, Buffer.from('\n%%EOF')]);
const file = (bytes: Buffer | string, type: string, more: Record<string, string> = {}) => () => new Response(typeof bytes === 'string' ? bytes : new Uint8Array(bytes), { headers: { 'content-type': type, ...more } });
const epub = async () => {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>');
  zip.file(
    'OEBPS/content.opf',
    `<package xmlns:dc="x"><metadata><dc:title>The Tide &amp; the Lamp</dc:title><dc:creator>Mara Quill</dc:creator><dc:language>en</dc:language><meta name="cover" content="c1"/></metadata>
     <manifest><item id="c1" href="images/front%20page.png" media-type="image/png"/></manifest></package>`
  );
  zip.file('OEBPS/images/front page.png', await sharp({ create: { width: 600, height: 900, channels: 3, background: '#335577' } }).png().toBuffer());
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};
const CC = { basis: 'open-licence', words: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };

describe('saving from an address', () => {
  it('keeps a file whose licence allows it, once per person, with where it came from', async () => {
    web['https://books.example.org/tides.pdf'] = file(PDF, 'application/pdf');
    const wish = { url: 'https://books.example.org/tides.pdf', pageUrl: 'https://books.example.org/tides', title: 'Tides', author: 'M. Quill', licence: CC, addedBy: 'address', chatId: 'c1', turnId: 't1' };
    const saved = await json('/save', { body: wish });
    expect(saved.body).toMatchObject({
      ok: true,
      outcome: 'kept',
      doc: { title: 'Tides', author: 'M. Quill', kind: 'pdf', kept: 'account', compression: 'none', originalBytes: PDF.length, storedBytes: PDF.length, licence: CC, addedBy: 'address', chatId: 'c1', turnId: 't1', pageUrl: wish.pageUrl, fileUrl: wish.url },
      usage: { usedBytes: PDF.length, heldBytes: 0, limitBytes: 500 * MB, maxFileBytes: 50 * MB, count: 1 }
    });
    expect(saved.body.doc.hash).toBe(createHash('sha256').update(PDF).digest('hex'));
    const [path] = [...db.objects.keys()];
    expect(path).toMatch(new RegExp(`^u/${ANN}/[0-9a-f-]{36}\\.pdf$`));
    expect(db.objects.get(path)).toEqual({ bytes: PDF, type: 'application/pdf' });

    expect((await json('/save', { body: wish })).body).toMatchObject({ outcome: 'already', doc: { id: saved.body.doc.id } });
    expect(asked, 'the second time nothing is fetched').toHaveLength(1);

    // The same bytes from somewhere else are the same file.
    web['https://mirror.example.net/t.pdf'] = file(PDF, 'application/octet-stream');
    expect((await json('/save', { body: { ...wish, url: 'https://mirror.example.net/t.pdf', pageUrl: undefined } })).body).toMatchObject({ outcome: 'already', doc: { id: saved.body.doc.id } });
    expect(db.objects.size).toBe(1);
    expect((await list()).usage).toMatchObject({ usedBytes: PDF.length, heldBytes: 0, count: 1 });
  });

  it('stays a link without evidence that a copy may be kept, and asks the site for nothing', async () => {
    for (const licence of [undefined, { basis: 'open-licence', words: 'free pdf' }, { basis: 'publisher-free', words: 'Free here', url: 'https://someone-else.example/free' }]) {
      const out = await json('/save', { body: { url: 'https://press.example.org/new-novel.pdf', title: 'New novel', licence } });
      expect(out.body).toMatchObject({ outcome: 'link', why: 'no-licence', doc: { kept: 'link', title: 'New novel' } });
      expect(out.body.doc.licence).toBeUndefined();
    }
    expect(asked).toEqual([]);
    expect((await list()).items, 'one link, not three').toHaveLength(1);
  });

  it('knows the free sources by themselves: a paper page gives its PDF', async () => {
    web['https://arxiv.org/pdf/2101.00001'] = file(PDF, 'application/pdf');
    const out = await json('/save', { body: { url: 'https://arxiv.org/abs/2101.00001', title: 'A paper' } });
    expect(out.body).toMatchObject({ outcome: 'kept', doc: { shelf: 'document', fileUrl: 'https://arxiv.org/pdf/2101.00001', pageUrl: 'https://arxiv.org/abs/2101.00001', licence: { basis: 'publisher-free', source: 'arXiv' } } });
  });

  it.each([
    ['a refusal', new Response('no', { status: 403 }), 'refused'],
    ['a payment request', new Response('pay', { status: 402 }), 'refused'],
    ['a page instead of the file', new Response('<!doctype html><p>Sign in', { headers: { 'content-type': 'text/html' } }), 'not-a-file'],
    ['a page that says it is a PDF', new Response('<html><body>Sign in', { headers: { 'content-type': 'application/pdf' } }), 'not-a-file'],
    ['a program', new Response(new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 1]), { headers: { 'content-type': 'application/pdf' } }), 'unsupported'],
    ['a missing file', new Response('gone', { status: 404 }), 'unreachable'],
    ['half a file', new Response(new Uint8Array(PDF.subarray(0, 100)), { headers: { 'content-type': 'application/pdf', 'content-length': '4000' } }), 'unreachable']
  ])('keeps only the link for %s', async (_what, answer, why) => {
    web['https://books.example.org/x.pdf'] = () => answer;
    const out = await json('/save', { body: { url: 'https://books.example.org/x.pdf', title: 'X', licence: CC } });
    expect(out.body).toMatchObject({ outcome: 'link', why, doc: { kept: 'link' } });
    expect(db.objects.size).toBe(0);
    expect(db.of(ANN)).toMatchObject({ used: 0, held: 0 });
  });

  it('never keeps a page behind a sign-in or a paywall, even when a page was wanted', async () => {
    web['https://journal.example.org/a.html'] = file('<html><script type="application/ld+json">{"isAccessibleForFree": false}</script><p>Start of it', 'text/html');
    web['https://journal.example.org/b.html'] = file('<html><form><input type="password"></form>', 'text/html');
    web['https://journal.example.org/c.html'] = file('<html><p>All of it</p></html>', 'text/html');
    const save = (name: string) => json('/save', { body: { url: `https://journal.example.org/${name}.html`, title: name, kind: 'html', licence: CC } });
    expect((await save('a')).body).toMatchObject({ outcome: 'link', why: 'refused' });
    expect((await save('b')).body).toMatchObject({ outcome: 'link', why: 'refused' });
    expect((await save('c')).body).toMatchObject({ outcome: 'kept', doc: { kind: 'html' } });
    expect([...db.objects.values()][0].type, 'a stored page is never served as a page').toBe('text/plain');
  });

  it('stops at the size limit, whether the site says the size or not', async () => {
    vi.stubEnv('LIBRARY_FILE_LIMIT_MB', '1');
    const big = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(2 * MB, 1)]);
    web['https://books.example.org/told.pdf'] = file(big, 'application/pdf', { 'content-length': String(big.length) });
    web['https://books.example.org/untold.pdf'] = file(big, 'application/pdf');
    expect((await json('/save', { body: { url: 'https://books.example.org/told.pdf', title: 'Told', licence: CC } })).body).toMatchObject({ outcome: 'link', why: 'too-big', doc: { originalBytes: big.length } });
    expect((await json('/save', { body: { url: 'https://books.example.org/untold.pdf', title: 'Untold', licence: CC } })).body).toMatchObject({ outcome: 'link', why: 'too-big' });
    expect((await json('/save', { body: { url: 'https://books.example.org/known.pdf', title: 'Known', sizeBytes: 9 * MB, licence: CC } })).body).toMatchObject({ outcome: 'link', why: 'too-big' });
    expect(asked, 'a known size is not even asked for').toHaveLength(2);
  });

  it('reaches only public https addresses, on every hop', async () => {
    expect((await json('/save', { body: { url: 'http://books.example.org/x.pdf', title: 'X', licence: CC } })).status).toBe(400);
    expect((await json('/save', { body: { url: 'https://inside.example.org/x.pdf', title: 'X', licence: CC } })).body).toMatchObject({ outcome: 'link', why: 'unreachable' });
    web['https://books.example.org/hop.pdf'] = () => new Response(null, { status: 302, headers: { location: 'https://inside.example.org/secret' } });
    expect((await json('/save', { body: { url: 'https://books.example.org/hop.pdf', title: 'Hop', licence: CC } })).body).toMatchObject({ outcome: 'link', why: 'unreachable' });
    expect(asked.map((a) => a.url)).toEqual(['https://books.example.org/hop.pdf']);
  });

  it('a save the app makes by itself keeps to robots.txt; one a person asked for does not need to', async () => {
    web['https://books.example.org/robots.txt'] = file('User-agent: *\nDisallow: /files/\nAllow: /files/open/', 'text/plain');
    web['https://books.example.org/files/a.pdf'] = file(PDF, 'application/pdf');
    const wish = { url: 'https://books.example.org/files/a.pdf', title: 'A', licence: CC };
    expect((await json('/save', { body: { ...wish, addedBy: 'auto' } })).body).toMatchObject({ outcome: 'link', why: 'refused', doc: { addedBy: 'auto' } });
    const byHand = await json('/save', { body: { ...wish, addedBy: 'address' } });
    expect(byHand.body, 'the link became the file').toMatchObject({ outcome: 'kept', doc: { kept: 'account' } });
    expect((await list()).items).toHaveLength(1);
  });

  it('keeps only the link when that is what was asked for, and has nothing to explain', async () => {
    const out = await json('/save', { body: { url: 'https://books.example.org/x.pdf', title: 'X', licence: CC, linkOnly: true } });
    expect(out.body).toMatchObject({ outcome: 'link', doc: { kept: 'link', licence: CC } });
    expect(out.body.why).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe('a file from the device', () => {
  it('packs words without losing any, and says both sizes', async () => {
    const words = Buffer.from('# Notes\n\n' + 'The tide comes in twice a day. '.repeat(400));
    const out = await upload(words, { name: 'my_tide notes.md', tags: [] });
    expect(out.body).toMatchObject({ outcome: 'kept', doc: { title: 'my tide notes', kind: 'md', shelf: 'document', compression: 'gzip', originalBytes: words.length, addedBy: 'upload' } });
    expect(out.body.doc.storedBytes).toBeLessThan(words.length / 5);
    expect(out.body.usage.usedBytes).toBe(out.body.doc.storedBytes);
    const [stored] = [...db.objects.values()];
    expect(stored.type).toBe('application/gzip');
    expect(gunzipSync(stored.bytes).equals(words)).toBe(true);

    const link = await json(`/items/${out.body.doc.id}/link`, { method: 'POST' });
    expect(link.body.link).toMatchObject({ compression: 'gzip', mimeType: 'text/markdown', url: expect.stringContaining('?for=300') });
  });

  it('packs a PDF only when that is really worth it', async () => {
    expect((await upload(PDF, { name: 'dense.pdf' })).body.doc).toMatchObject({ kind: 'pdf', compression: 'none', storedBytes: PDF.length });
    const loose = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200_000, 0x20)]);
    const packed = (await upload(loose, { name: 'loose.pdf' })).body.doc;
    expect(packed).toMatchObject({ kind: 'pdf', compression: 'gzip', originalBytes: loose.length });
    expect(packed.storedBytes).toBeLessThan(2000);
  });

  it("reads a book's title, author, language and cover from the book", async () => {
    const book = await epub();
    const out = await upload(book, { name: 'download(3).epub' });
    expect(out.body.doc).toMatchObject({ title: 'The Tide & the Lamp', author: 'Mara Quill', language: 'en', shelf: 'book', kind: 'epub', compression: 'none', storedBytes: book.length });
    const cover = [...db.objects.entries()].find(([p]) => p.endsWith('.cover.webp'))!;
    expect(out.body.doc.cover).toContain(cover[0]);
    expect(await sharp(cover[1].bytes).metadata()).toMatchObject({ format: 'webp', width: 320, height: 480 });
    expect(out.body.usage.usedBytes, 'a cover takes none of the room').toBe(book.length);
  });

  it('goes by the bytes, not the name', async () => {
    expect((await upload(Buffer.from([0x4d, 0x5a, 0, 0, 1, 2, 3]), { name: 'book.pdf' })).body.error).toMatchObject({ code: 'NOT_KEPT', details: { why: 'unsupported' } });
    const zip = await new JSZip().file('a.txt', 'x').generateAsync({ type: 'nodebuffer' });
    expect((await upload(zip, { name: 'book.epub' })).status).toBe(415);
    expect((await upload(Buffer.alloc(0), { name: 'empty.txt' })).status).toBe(415);
    expect(db.objects.size).toBe(0);
  });

  it('says so when the library is full or the file is too large, and keeps nothing', async () => {
    vi.stubEnv('LIBRARY_LIMIT_MB', String(10_000 / MB));
    expect((await upload(PDF, { name: 'one.pdf' })).status).toBe(200);
    const again = Buffer.from(PDF);
    again[20] ^= 1;
    await upload(again, { name: 'two.pdf' });
    again[21] ^= 1;
    const full = await upload(again, { name: 'three.pdf' });
    expect(full).toMatchObject({ status: 409, body: { error: { details: { why: 'full' } } } });
    expect((await list()).items).toHaveLength(2);
    expect((await upload(Buffer.concat([PDF, PDF, PDF]), { name: 'large.pdf' })).status).toBe(413);
    expect(db.objects.size).toBe(2);
  });

  it('gives the room back when the upload does not land', async () => {
    db.fail.upload = 'storage is having a moment';
    expect((await upload(PDF, { name: 'a.pdf' })).status).toBe(503);
    expect(db.of(ANN)).toMatchObject({ used: 0, held: 0, count: 0 });
    expect(db.holds.size).toBe(0);
  });

  it('is on the shelf when only the answer that said so was lost, and its file stays', async () => {
    db.fail.answerOf = 'settle';
    const out = await upload(PDF, { name: 'a.pdf' });
    expect(out.body).toMatchObject({ ok: true, outcome: 'kept', doc: { title: 'a' } });
    expect(db.objects.size).toBe(1);
    expect(db.objects.has([...db.items.values()][0].object_path!)).toBe(true);
    expect(db.of(ANN)).toMatchObject({ used: PDF.length, held: 0, count: 1 });

    db.fail.answerOf = 'settle';
    expect((await upload(PDF, { name: 'again.pdf' })).body, 'the same file a second time').toMatchObject({ outcome: 'already', doc: { id: out.body.doc.id } });
    expect(db.objects.size).toBe(1);
    expect(db.objects.has([...db.items.values()][0].object_path!)).toBe(true);
    expect(db.holds.size).toBe(0);
  });

  it('an upload that lands after its time ran out is cleared later, not forgotten', async () => {
    db.fail.lateUpload = true;
    expect((await upload(PDF, { name: 'a.pdf' })).status).toBe(503);
    expect(db.of(ANN), 'the room is back at once').toMatchObject({ used: 0, held: 0, count: 0 });
    const [late] = [...db.objects.keys()];
    expect([...db.holds.values()]).toMatchObject([{ lapsed: true, paths: [late] }]);
    db.fail.lateUpload = false;
    await upload(Buffer.from('one more'), { name: 'b.txt' });
    expect(db.objects.has(late), 'it could still be on its way').toBe(true);
    for (const hold of db.holds.values()) hold.at = Date.now() - 31 * 60_000;
    await upload(Buffer.from('and another'), { name: 'c.txt' });
    expect(db.objects.has(late)).toBe(false);
    expect(db.holds.size).toBe(0);
  });

  it('a slow upload keeps nobody waiting, and one person cannot hold every place', async () => {
    const slow: { end: () => void; done: Promise<Response> }[] = [];
    const startSlow = () => {
      const body = new Readable({ read: () => undefined });
      body.push(Buffer.from('the first words '));
      const done = fetch(`${base}/files`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Library-File': Buffer.from(`{"name":"slow ${slow.length}.txt"}`).toString('base64url') }, body: Readable.toWeb(body) as never, duplex: 'half' } as RequestInit);
      slow.push({ end: () => (body.push(Buffer.from(`and the last ${slow.length}${Math.random()}`)), body.push(null)), done });
    };
    for (let i = 0; i < 3; i += 1) startSlow();
    await vi.waitFor(() => expect(onDisk()).toHaveLength(3));
    expect((await upload(PDF, { name: 'mine too.pdf' })).body.error, 'three at once is enough for one person').toMatchObject({ details: { why: 'busy' } });
    user = BEN;
    expect((await upload(PDF, { name: 'ben.pdf' })).body).toMatchObject({ outcome: 'kept' });
    for (const s of slow) s.end();
    for (const s of slow) expect((await s.done).status).toBe(200);
    user = ANN;
    expect((await upload(PDF, { name: 'and now.pdf' })).body).toMatchObject({ outcome: 'kept' });
  });

  it('clears what an earlier save left behind', async () => {
    db.objects.set(`u/${ANN}/lost.pdf`, { bytes: PDF, type: 'application/pdf' });
    db.holds.set('lost', { owner: ANN, bytes: 5, paths: [`u/${ANN}/lost.pdf`], lapsed: true });
    await upload(PDF, { name: 'a.pdf' });
    expect(db.objects.has(`u/${ANN}/lost.pdf`)).toBe(false);
    expect(db.holds.size).toBe(0);
  });
});

describe('an item on the shelf', () => {
  let doc: LibraryDoc;
  beforeEach(async () => {
    web['https://books.example.org/tides.pdf'] = file(PDF, 'application/pdf');
    doc = (await json('/save', { body: { url: 'https://books.example.org/tides.pdf', title: 'Tides', licence: CC } })).body.doc;
  });

  it('takes a new title, tags without repeats, and what the reader learned', async () => {
    await json(`/items/${doc.id}`, { method: 'PATCH', body: { title: '  Tides, second edition ', tags: ['Physics', 'physics', ' exam  week '], pageCount: 240, language: 'en', kept: 'link', stored_bytes: 0 } });
    expect((await list()).items[0]).toMatchObject({ title: 'Tides, second edition', tags: ['Physics', 'exam week'], pageCount: 240, language: 'en', kept: 'account', storedBytes: PDF.length });
    expect((await json(`/items/${doc.id}`, { method: 'PATCH', body: { kept: 'link' } })).status).toBe(400);
  });

  it('remembers the newest place', async () => {
    const at = Date.now() - 5000;
    expect((await json(`/items/${doc.id}/place`, { method: 'PUT', body: { at: 'p:12', percent: 5, label: 'Page 12 of 240', when: at } })).body.kept).toBe(true);
    expect((await json(`/items/${doc.id}/place`, { method: 'PUT', body: { at: 'p:3', percent: 1, when: at - 60_000 } })).body.kept).toBe(false);
    expect((await json(`/items/${doc.id}`)).body.item).toMatchObject({ place: { at: 'p:12', percent: 5, label: 'Page 12 of 240', when: at }, openedAt: at });
  });

  it('keeps highlights with their note and where they were asked', async () => {
    const h = '30000000-0000-4000-8000-000000000001';
    const mark = { at: 'p:12:40-80', text: 'the moon pulls\nthe water', note: 'why twice?', hue: 3, label: 'Page 12', asked: [{ chatId: 'c1', turnId: 't9', when: 5 }], createdAt: 1000, updatedAt: 2000 };
    expect((await json(`/items/${doc.id}/highlights/${h}`, { method: 'PUT', body: mark })).status).toBe(200);
    expect((await json(`/items/${doc.id}`)).body.item.highlights).toEqual([{ id: h, ...mark }]);
    expect((await json(`/items/${doc.id}/highlights/${h}`, { method: 'PUT', body: { at: 'p:1', text: '  ' } })).status).toBe(400);
    expect((await json(`/items/${doc.id}/highlights/not-an-id`, { method: 'PUT', body: mark })).status).toBe(400);
    await json(`/items/${doc.id}/highlights/${h}`, { method: 'DELETE' });
    expect((await json(`/items/${doc.id}`)).body.item.highlights).toEqual([]);
  });

  it('keeps the words of a highlight cut in the middle of an emoji, and says so when some cannot be kept', async () => {
    const put = (body: unknown) => json(`/items/${doc.id}/highlights/30000000-0000-4000-8000-000000000002`, { method: 'PUT', body });
    expect((await put({ at: 'p:1', text: '\ud83d and a wave \ud83c\udf0a', note: 'nul \u0000 here', label: `${'x'.repeat(119)}\ud83c\udf0a` })).status).toBe(200);
    expect((await json(`/items/${doc.id}`)).body.item.highlights[0]).toMatchObject({ text: ' and a wave \ud83c\udf0a', note: 'nul  here', label: 'x'.repeat(119) });
    expect((await json(`/items/${doc.id}`, { method: 'PATCH', body: { title: 'Waves \udf0a', tags: ['sea \ud83c'] } })).status).toBe(200);
    expect((await json(`/items/${doc.id}`)).body.item).toMatchObject({ title: 'Waves', tags: ['sea'] });
    for (const code of ['22P05', '22P02', '22021', '23514']) {
      db.fail.rpc = { code, message: 'refused' };
      const out = await put({ at: 'p:1', text: 'x' });
      expect(out, 'nothing to try again with the same words').toMatchObject({ status: 400, body: { error: { code: 'BAD_WORDS', message: expect.stringContaining('then try again') } } });
    }
  });

  it('has room for so many highlights, and says what to do when it is used up', async () => {
    for (let i = 0; i < 520; i += 1) db.marks.set(`m${i}`, { id: `m${i}`, item_id: i % 2 ? doc.id : 'another', owner_id: ANN, at_place: 'p:1', body: 'x'.repeat(4000), note: 'y'.repeat(3900), asked: [] } as never);
    const out = await json(`/items/${doc.id}/highlights/30000000-0000-4000-8000-000000000003`, { method: 'PUT', body: { at: 'p:1', text: 'z'.repeat(4000) } });
    expect(out).toMatchObject({ status: 409, body: { error: { code: 'FULL', message: expect.stringContaining('Remove some') } } });
  });

  it('reads one shelf at a time for one person', async () => {
    let now = 0;
    let most = 0;
    const { rpc } = db.client;
    db.client.rpc = async (name, args) => {
      now += 1;
      most = Math.max(most, now);
      await new Promise((ok) => setTimeout(ok, 5));
      return rpc(name, args).finally(() => (now -= 1));
    };
    const all = await Promise.all(Array.from({ length: 6 }, () => json('/')));
    expect(all.every((r) => r.body.items.length === 1)).toBe(true);
    expect(most).toBe(1);
  });

  it('takes a cover the reader drew, made small, and lets the old one go', async () => {
    const png = await sharp({ create: { width: 900, height: 1200, channels: 3, background: '#aa5500' } }).png().toBuffer();
    const put = (body: Buffer, type = 'image/png') => fetch(`${base}/items/${doc.id}/cover`, { method: 'PUT', headers: { 'Content-Type': type }, body: new Uint8Array(body) });
    expect((await put(png)).status).toBe(200);
    expect((await put(png)).status).toBe(200);
    expect([...db.objects.keys()].filter((p) => p.endsWith('.cover.webp'))).toHaveLength(1);
    expect((await put(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml')).status).toBe(415);
  });

  it('can become a link again, and gives its room back', async () => {
    const out = await json(`/items/${doc.id}/to-link`, { method: 'POST' });
    expect(out.body).toMatchObject({ item: { kept: 'link', fileUrl: 'https://books.example.org/tides.pdf', originalBytes: PDF.length }, usage: { usedBytes: 0, count: 1 } });
    expect(db.objects.size).toBe(0);
    expect((await json(`/items/${doc.id}/link`, { method: 'POST' })).body.error.code).toBe('LINK_ONLY');

    // The file comes back with a cover of its own: the old picture goes.
    db.items.get(doc.id)!.cover_path = `u/${ANN}/old.cover.webp`;
    db.objects.set(`u/${ANN}/old.cover.webp`, { bytes: Buffer.from('x'), type: 'image/webp' });
    web['https://books.example.org/tides.pdf'] = file(await epub(), 'application/epub+zip');
    expect((await json('/save', { body: { url: 'https://books.example.org/tides.pdf', title: 'Tides', licence: CC } })).body).toMatchObject({ outcome: 'kept', doc: { id: doc.id } });
    expect([...db.objects.keys()].sort()).toEqual([db.items.get(doc.id)!.object_path, db.items.get(doc.id)!.cover_path].sort());
    expect(db.holds.size).toBe(0);
    await json(`/items/${doc.id}`, { method: 'DELETE' });

    const own = (await upload(Buffer.from('my own words, kept'), { name: 'mine.txt' })).body.doc;
    expect((await json(`/items/${own.id}/to-link`, { method: 'POST' })).body.error.code, 'there is no address to go back to').toBe('NO_ADDRESS');
    expect(db.objects.size, 'and the file stays').toBe(1);
  });

  it('goes for good when it is removed, file first', async () => {
    expect((await json(`/items/${doc.id}`, { method: 'DELETE' })).body.usage).toMatchObject({ usedBytes: 0, count: 0 });
    expect(db.objects.size).toBe(0);
    expect((await list()).items).toEqual([]);
    expect((await json(`/items/${doc.id}`, { method: 'DELETE' })).status, 'twice is fine').toBe(200);
  });

  it('is nobody else\'s to see or change', async () => {
    user = BEN;
    expect((await list()).items).toEqual([]);
    for (const [method, path, body] of [
      ['GET', '', undefined],
      ['POST', '/link', undefined],
      ['POST', '/to-link', undefined],
      ['PATCH', '', { title: 'Mine now' }]
    ] as const) expect((await json(`/items/${doc.id}${path}`, { method, body })).status, `${method} ${path}`).toBe(404);
    await json(`/items/${doc.id}`, { method: 'DELETE' });
    await json(`/items/${doc.id}/place`, { method: 'PUT', body: { at: 'p:1', percent: 1 } });
    expect((await json(`/items/${doc.id}/highlights/30000000-0000-4000-8000-000000000001`, { method: 'PUT', body: { at: 'p:1', text: 'x' } })).status).toBe(404);
    user = ANN;
    expect((await list()).items[0]).toMatchObject({ title: 'Tides', highlights: [] });
    expect((await list()).items[0].place).toBeUndefined();
  });
});

describe('when it cannot be reached', () => {
  it('has a limit on saves of its own, and a separate one for places and highlights', async () => {
    const save = () => json('/save', { body: { url: 'https://books.example.org/x.pdf', title: 'X', linkOnly: true } });
    for (let i = 0; i < 20; i += 1) expect((await save()).status).toBe(200);
    expect((await save()).status).toBe(429);
    const [item] = (await list()).items;
    expect((await json(`/items/${item.id}/place`, { method: 'PUT', body: { at: 'p:1', percent: 1 } })).status).toBe(200);
  });
  it('needs a person', async () => {
    user = null;
    expect((await json('/')).status).toBe(401);
  });
  it('says storage is off until the tables exist, and never breaks', async () => {
    box.enabled = false;
    expect((await json('/')).body).toEqual({ ok: false, reason: 'storage_disabled' });
    box.enabled = true;
    for (const code of ['PGRST202', '42P01', '42883', 'PGRST205']) {
      db.fail.rpc = { code, message: 'missing' };
      expect((await json('/')).body).toEqual({ ok: false, reason: 'storage_disabled' });
    }
    db.fail.rpc = null;
    db.fail.upload = 'Bucket not found';
    expect((await upload(PDF, { name: 'a.pdf' })).body).toEqual({ ok: false, reason: 'storage_disabled' });
  });
  it('answers calmly when the database does not', async () => {
    db.fail.rpc = { code: 'XX000', message: 'secret detail' };
    const out = await json('/');
    expect(out.status).toBe(503);
    expect(JSON.stringify(out.body)).not.toContain('secret detail');
    expect(out.headers.get('cache-control')).toBe('no-store');
  });
});

describe('the account is deleted', () => {
  it('every file and cover the person kept goes with it, and nobody else loses one', async () => {
    expect((await upload(await epub(), { name: 'tide.epub' })).body.ok).toBe(true);
    // What a script made in a chat, as the shelf is given it.
    expect((await upload(PDF, { name: 'budget.pdf', chatId: 'c1', turnId: 't1' })).body.ok).toBe(true);
    user = BEN;
    expect((await upload(PDF, { name: 'mine.pdf' })).body.ok).toBe(true);
    const bens = [...db.objects.keys()].filter((p) => p.includes(BEN));
    expect([db.objects.size, bens.length]).toEqual([4, 1]);

    const buckets: Record<string, Map<string, unknown>> = { 'chat-library': db.objects };
    const deps = {
      buckets: defaultDeps().buckets,
      publicBucket: 'comic-assets',
      privateBucket: 'comic-private',
      storage: {
        list: async (bucket: string, folder: string, limit: number) =>
          [...(buckets[bucket]?.keys() ?? [])].filter((p) => p.startsWith(`${folder}/`)).slice(0, limit).map((p) => ({ name: p.slice(folder.length + 1), id: p })),
        remove: async (bucket: string, paths: string[]) => paths.forEach((p) => buckets[bucket].delete(p))
      },
      store: { publicationKeys: async () => [], progress: async () => undefined, purgeRows: async () => 0 },
      editionKeys: async () => new Set<string>(),
      renewal: { cancelAll: async () => 0 },
      apple: { revoke: async () => 'none' },
      connectors: { revokeAll: async () => 0 },
      auth: { deleteUser: async () => 'deleted' }
    } as unknown as DeletionDeps;
    const row = { user_id: ANN, status: 'purging', requested_at: '', purge_after: '', renewal_stopped: false, purge_step: null, attempts: 1, kept_private: 0 } as DeletionRow;
    expect(await purgeAccount(row, deps)).toBe('purged');
    expect([...db.objects.keys()]).toEqual(bens);
  });
});
