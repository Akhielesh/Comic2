// @vitest-environment node
// The route that hands a file from the web through to the reader, over HTTP, with a web that never leaves the test.
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const box = vi.hoisted(() => ({ hits: new Map<string, number>() }));
vi.mock('../middleware/rateLimitStore.js', () => ({
  getRateLimitStore: () => ({
    hit: async (key: string, windowMs: number) => {
      const count = (box.hits.get(key) ?? 0) + 1;
      box.hits.set(key, count);
      return { count, resetAt: Date.now() + windowMs };
    }
  })
}));

const { filesRouter, FILE_OPEN_LIMITS, FILES_AT_ONCE } = await import('./files.js');
const { __setNetForTests } = await import('../ai/tools/safeNet.js');
const { PASS_MAX_BYTES } = await import('../library/passFile.js');

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(9000, 0x20), Buffer.from('%%EOF')]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 9, 0, 0, 0, 9, 8, 6, 0, 0, 0]);
const page = '<!doctype html><html><body><form><input type="password"></form></body></html>';

let server: Server;
let base = '';
let user: string | null = null;
let web: Record<string, () => Response | Promise<Response>>;
let asked: { url: string; headers: Headers }[];
let restore: () => void;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (user) req.user = { id: user } as never;
    next();
  });
  app.use('/api/files', filesRouter);
  server = app.listen(0);
  await new Promise((ok) => server.once('listening', ok));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/files/open`;
});
afterAll(() => new Promise((ok) => server.close(ok)));
beforeEach(() => {
  box.hits.clear();
  user = null;
  web = {};
  asked = [];
  restore = __setNetForTests({
    resolve: async (host) => [{ address: host === 'inside.example.org' ? '10.0.0.8' : '93.184.215.14', family: 4 }],
    transport: async (url, init) => {
      asked.push({ url: String(url), headers: new Headers(init?.headers) });
      const answer = web[String(url)];
      if (!answer) throw new TypeError('no such place');
      return answer();
    }
  });
});
afterEach(() => restore());

const open = (url: unknown): Promise<Response> => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: 'session=mine', Referer: 'https://app.example/chat' }, body: JSON.stringify({ url }) });
const refusal = async (url: unknown): Promise<[number, string]> => {
  const res = await open(url);
  const { error } = (await res.json()) as { error: { code: string; message: string } };
  // One or two plain sentences, with what to do next.
  expect(error.message).toMatch(/^[A-Z].+\.$/);
  expect(error.message).not.toMatch(/[!—]/);
  return [res.status, error.code];
};
const answer = (body: BodyInit, headers: Record<string, string> = {}, status = 200) => () => new Response(body, { status, headers });

describe('POST /api/files/open', () => {
  it('hands the bytes through, with a type from the bytes and a name', async () => {
    web['https://papers.example.org/a/tides.pdf'] = answer(PDF, { 'content-type': 'application/octet-stream', 'content-length': String(PDF.length) });
    const res = await open('https://papers.example.org/a/tides.pdf#page=3');
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).equals(PDF)).toBe(true);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-length')).toBe(String(PDF.length));
    expect(res.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''tides.pdf");
    // Never a page of ours, and never kept on the way.
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('tells the site nothing about who asks', async () => {
    web['https://papers.example.org/a.png'] = answer(PNG);
    await (await open('https://papers.example.org/a.png')).arrayBuffer();
    const [{ headers }] = asked;
    expect(headers.get('cookie')).toBeNull();
    expect(headers.get('referer')).toBeNull();
    expect(headers.get('authorization')).toBeNull();
    expect(headers.get('user-agent')).toContain('DreamStream');
  });

  it('takes the name the site gives, without folders, and adds an ending that is missing', async () => {
    web['https://papers.example.org/get?id=7'] = answer(PDF, { 'content-disposition': "attachment; filename*=UTF-8''..%2F..%2FTides%20%E2%80%AEof.pdf" });
    web['https://papers.example.org/pdf/2301.00001'] = answer(PDF);
    expect((await open('https://papers.example.org/get?id=7')).headers.get('content-disposition')).toContain('Tides%20of.pdf');
    expect((await open('https://papers.example.org/pdf/2301.00001')).headers.get('content-disposition')).toContain('2301.00001.pdf');
  });

  it('follows a redirect, and looks at each address on the way', async () => {
    web['https://papers.example.org/go'] = answer('', { location: 'https://files.example.org/tides.pdf' }, 302);
    web['https://files.example.org/tides.pdf'] = answer(PDF);
    expect((await open('https://papers.example.org/go')).status).toBe(200);
    web['https://papers.example.org/trick'] = answer('', { location: 'https://inside.example.org/secret.pdf' }, 302);
    web['https://inside.example.org/secret.pdf'] = answer(PDF);
    asked = [];
    expect(await refusal('https://papers.example.org/trick')).toEqual([502, 'SITE_UNREACHABLE']);
    expect(asked.map((a) => a.url)).toEqual(['https://papers.example.org/trick']);
  });

  it('refuses an address that is not a public https one', async () => {
    for (const url of [undefined, 7, '', 'tides.pdf', 'ftp://example.org/a.pdf', 'file:///etc/hosts', 'javascript:alert(1)', 'https://ann:secret@example.org/a.pdf', 'https://127.0.0.1/a.pdf', 'https://localhost/a.pdf', 'https://169.254.169.254/latest', 'https://inside.example.org/a.pdf', `https://example.org/${'a'.repeat(5000)}`])
      expect(await refusal(url), String(url).slice(0, 40)).toEqual([400, 'BAD_ADDRESS']);
    expect(asked).toEqual([]);
  });

  it('asks for http as https', async () => {
    web['https://papers.example.org/a.pdf'] = answer(PDF);
    expect((await open('http://papers.example.org/a.pdf')).status).toBe(200);
  });

  it('takes no for an answer', async () => {
    for (const status of [401, 402, 403, 407, 429, 451]) {
      web['https://shop.example.org/book.pdf'] = answer('no', {}, status);
      expect(await refusal('https://shop.example.org/book.pdf')).toEqual([403, 'SITE_REFUSED']);
      box.hits.clear();
    }
    expect(asked).toHaveLength(6);
  });

  it('says when the file is gone, or the site does not answer', async () => {
    web['https://example.org/old.pdf'] = answer('not here', {}, 404);
    web['https://example.org/broken.pdf'] = answer('oh', {}, 500);
    expect(await refusal('https://example.org/old.pdf')).toEqual([404, 'FILE_GONE']);
    expect(await refusal('https://example.org/broken.pdf')).toEqual([502, 'SITE_UNREACHABLE']);
    expect(await refusal('https://nowhere.example.org/a.pdf')).toEqual([502, 'SITE_UNREACHABLE']);
  });

  it('refuses a web page, whatever it is called', async () => {
    web['https://example.org/a.pdf'] = answer(page, { 'content-type': 'application/pdf' });
    web['https://example.org/b.pdf'] = answer('Please wait while we check your browser.', { 'content-type': 'text/html; charset=utf-8' });
    web['https://example.org/c.html'] = answer(page, { 'content-type': 'text/html' });
    for (const name of ['a.pdf', 'b.pdf', 'c.html']) expect(await refusal(`https://example.org/${name}`)).toEqual([415, 'IS_A_PAGE']);
  });

  it('refuses a program, what it does not know, and nothing at all', async () => {
    web['https://example.org/setup.pdf'] = answer(Buffer.concat([Buffer.from('MZ'), Buffer.alloc(300)]));
    web['https://example.org/thing'] = answer(Buffer.from([0, 1, 2, 3, 0, 0, 7, 9, 250, 0]));
    web['https://example.org/empty.pdf'] = answer('');
    expect(await refusal('https://example.org/setup.pdf')).toEqual([415, 'UNSUPPORTED_FILE']);
    expect(await refusal('https://example.org/thing')).toEqual([415, 'UNSUPPORTED_FILE']);
    expect(await refusal('https://example.org/empty.pdf')).toEqual([422, 'EMPTY_FILE']);
  });

  it('refuses a file that is too large before it takes any of it', async () => {
    web['https://example.org/big.pdf'] = answer(PDF, { 'content-length': String(PASS_MAX_BYTES + 1) });
    expect(await refusal('https://example.org/big.pdf')).toEqual([413, 'FILE_TOO_LARGE']);
  });

  it('breaks off when a file grows past the limit, or ends early', async () => {
    let sent = 0;
    web['https://example.org/endless.pdf'] = () =>
      new Response(
        new ReadableStream({
          pull(c) {
            c.enqueue(sent ? new Uint8Array(1024 * 1024) : PDF);
            sent += 1;
          }
        })
      );
    const endless = await open('https://example.org/endless.pdf');
    expect(endless.status).toBe(200);
    await expect(endless.arrayBuffer()).rejects.toThrow();
    expect(sent).toBeLessThan(40);
    web['https://example.org/half.pdf'] = answer(PDF, { 'content-length': String(PDF.length + 500) });
    await expect((await open('https://example.org/half.pdf')).arrayBuffer()).rejects.toThrow();
  });

  it('counts by person', async () => {
    web['https://example.org/a.png'] = answer(PNG);
    const [{ maxRequests }] = FILE_OPEN_LIMITS;
    user = 'one';
    for (let i = 0; i < maxRequests; i += 1) await (await open('https://example.org/a.png')).arrayBuffer();
    const res = await open('https://example.org/a.png');
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
    expect(((await res.json()) as { error: { message: string } }).error.message).toMatch(/You can go on in/);
    user = 'another';
    expect((await open('https://example.org/a.png')).status).toBe(200);
    expect(asked).toHaveLength(maxRequests + 1);
  });

  it('passes a few files at once for a person, and has room again when one is closed', async () => {
    web['https://example.org/slow.pdf'] = () => new Response(new ReadableStream({ start: (c) => c.enqueue(Buffer.concat([PDF, Buffer.alloc(9000)])) }));
    web['https://example.org/a.png'] = answer(PNG);
    user = 'reader';
    const closers = Array.from({ length: FILES_AT_ONCE.person }, () => new AbortController());
    const waiting = await Promise.all(closers.map(({ signal }) => fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://example.org/slow.pdf' }), signal })));
    expect(waiting.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await refusal('https://example.org/a.png')).toEqual([429, 'FILES_ON_THE_WAY']);
    // Somebody else is not held up by it.
    user = 'another';
    expect((await open('https://example.org/a.png')).status).toBe(200);
    user = 'reader';
    closers[0].abort();
    await vi.waitFor(async () => expect((await open('https://example.org/a.png')).status).toBe(200));
    closers.forEach((c) => c.abort());
  });

  it('is for people with an account: the server mounts it behind the sign-in', () => {
    const index = readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');
    const at = index.indexOf("app.use('/api/files'");
    expect(at).toBeGreaterThan(index.indexOf("app.use('/api', requireAuth);"));
    expect(index.split("app.use('/api/files'")).toHaveLength(2);
  });
});
