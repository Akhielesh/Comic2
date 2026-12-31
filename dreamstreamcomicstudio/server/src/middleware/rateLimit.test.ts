// @vitest-environment node
// The request limits as a person meets them: words for people, and one question to the chat counted once.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRateLimit, limitByPath, requesterLine } from './rateLimit.js';

let server: ReturnType<ReturnType<typeof express>['listen']>;
let base = '';
let n = 0;

beforeEach(async () => {
  n += 1;
  const app = express();
  const text = createRateLimit({ scope: `t-text-${n}`, windowMs: 86_400_000, maxRequests: 2 });
  const helper = createRateLimit({ scope: `t-helper-${n}`, windowMs: 86_400_000, maxRequests: 3 });
  app.use('/api/chat', limitByPath(['/title', '/followups', '/memory'], helper, text), (_req, res) => void res.json({ ok: true }));
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat`;
});
afterEach(() => new Promise<void>((resolve) => { server.close(() => resolve()); }));

const ask = async (path: string) => (await fetch(`${base}${path}`, { method: 'POST' })).status;

describe('the chat’s own requests around an answer', () => {
  it('do not use up the person’s requests, and are limited themselves', async () => {
    expect([await ask('/stream'), await ask('/title'), await ask('/followups'), await ask('/memory')]).toEqual([200, 200, 200, 200]);
    // The second question still goes through; the third is one too many.
    expect([await ask('/stream'), await ask('/stream')]).toEqual([200, 429]);
    expect(await ask('/title')).toBe(429);
  });

  it('are the ones the server mounts that way', () => {
    const index = fs.readFileSync(fileURLToPath(new URL('../index.ts', import.meta.url)), 'utf8');
    expect(index).toContain("limitByPath(['/title', '/followups', '/memory'], chatHelperRateLimit, textRateLimit)");
    expect(index).toContain("app.use('/api/chat', chatRateLimit,");
    expect(index).toContain("app.use('/api/chat/compact', chatHelperRateLimit,");
  });
});

it('a limit speaks to a person: how long to wait, and not what the limit is called', async () => {
  await ask('/stream');
  await ask('/stream');
  const res = await fetch(`${base}/stream`, { method: 'POST' });
  const { error } = await res.json();
  expect(error.message).toMatch(/^Many requests in a short time\. You can go on in \d+ (second|minute|hour)s?\.$/);
  expect(error.message).not.toContain('t-text');
  // What a page needs to say it itself, and to know it from a model that is busy.
  expect(error).toMatchObject({ code: 'RATE_LIMITED', details: { scope: `t-text-${n}` } });
  expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
});

it('counts a line, not each of the addresses it can use', () => {
  expect(new Set(['2001:db8:1:2::1', '2001:db8:1:2:ffff:abcd:0:9', '2001:0db8:0001:0002:0:0:0:7', '2001:db8:1:2::1%eth0'].map(requesterLine))).toEqual(new Set(['2001:db8:1:2::/64']));
  expect(requesterLine('2001:db8:1:3::1')).not.toBe(requesterLine('2001:db8:1:2::1'));
  // An older address written the newer way is the same address.
  expect(['198.51.100.7', '::ffff:198.51.100.7', '::ffff:c633:6407'].map(requesterLine)).toEqual(['198.51.100.7', '198.51.100.7', '198.51.100.7']);
  expect(['::1', undefined, ''].map(requesterLine)).toEqual(['0:0:0:0::/64', 'unknown', 'unknown']);
});
