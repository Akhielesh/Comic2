// @vitest-environment node
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { errorHandler } from '../middleware/errors.js';
import { jsonParts, refuseCrowdedBody } from './jsonParts.js';

const count = (value: string, most = 1_000_000): number => jsonParts(Buffer.from(value), most);

describe('counting what JSON holds before it is parsed', () => {
  it('counts lists, records, strings and commas, and not what stands inside a string', () => {
    expect(count('[["a","b"],{"c":1}]')).toBe(3 + 2 + 3);
    expect(count(JSON.stringify(['one, [two], {three}, "four" and \\', 'five\\"']))).toBe(4);
    expect(count(JSON.stringify({ text: 'é漢\n"quoted"\\\\' }))).toBe(3);
    expect(count('')).toBe(0);
  });
  it('stops at the limit, and at text that is not JSON', () => {
    expect(count(`[${'{},'.repeat(1000)}{}]`, 100)).toBe(101);
    expect(count('["never ends')).toBe(2);
  });
  it('is quick for a long text and for millions of small things', () => {
    const at = performance.now();
    count(JSON.stringify(['word '.repeat(2_000_000)]));
    count(JSON.stringify(['\\'.repeat(3_000_000)]));
    count('""'.repeat(5_000_000), 100_000);
    expect(performance.now() - at).toBeLessThan(2_000);
  });
});

describe('the body of a request', () => {
  const crowded = `[${'{},'.repeat(700_000)}{}]`;
  const post = async (body: BodyInit, headers: Record<string, string> = {}): Promise<[number, string]> => {
    const app = express();
    app.use(express.json({ limit: '10mb', verify: refuseCrowdedBody }));
    app.post('/', (req, res) => void res.json({ got: Array.isArray(req.body) ? req.body.length : Object.keys(req.body).length }));
    app.use(errorHandler);
    const server = app.listen(0, '127.0.0.1');
    await new Promise((ok) => server.once('listening', ok));
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body });
    const said = await res.text();
    await new Promise((ok) => server.close(ok));
    return [res.status, said];
  };

  it('is taken when it is long, and refused when it holds millions of small things', async () => {
    expect(await post(JSON.stringify({ picture: 'A'.repeat(9_000_000), words: 'one, two, '.repeat(1000) }))).toEqual([200, '{"got":2}']);
    const [status, said] = await post(crowded);
    expect(status).toBe(413);
    expect(said).toContain('too much to send at once');
    expect((await post(gzipSync(crowded), { 'Content-Encoding': 'gzip' }))[0]).toBe(413);
    // Written another way the same signs would not be found.
    expect((await post(Buffer.from('["\\"",{},{}]', 'utf16le'), { 'Content-Type': 'application/json; charset=utf-16le' }))[0]).toBe(415);
  });
  it('is looked at that way by the server', () => {
    expect(readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8')).toContain('express.json({ limit: MAX_BODY_SIZE, verify: refuseCrowdedBody })');
  });
});
