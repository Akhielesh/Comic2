// @vitest-environment node
// The reader's route: a page as blocks, the same story at open publishers, and never raw error text.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';

const readArticleKept = vi.fn();
const findOpenCoverage = vi.fn();
vi.mock('../ai/tools/readArticle.js', async (importOriginal) => ({ ...(await importOriginal<object>()), readArticleKept: (...a: unknown[]) => readArticleKept(...a) }));
vi.mock('../ai/tools/openCoverage.js', () => ({ findOpenCoverage: (...a: unknown[]) => findOpenCoverage(...a) }));

let server: Server;
let base = '';
beforeAll(async () => {
  const { chatPublicRouter } = await import('./chat.js');
  const app = express();
  app.use('/api/chat', chatPublicRouter);
  server = app.listen(0);
  await new Promise((done) => server.once('listening', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/chat/read-url`;
}, 60_000);
afterAll(() => new Promise((done) => server.close(done)));
beforeEach(() => {
  readArticleKept.mockReset();
  findOpenCoverage.mockReset();
});

const ask = async (query: Record<string, string>) => {
  const res = await fetch(`${base}?${new URLSearchParams(query)}`);
  return { status: res.status, body: await res.json() };
};

describe('GET /api/chat/read-url', () => {
  it('needs an address', async () => {
    expect((await ask({})).status).toBe(400);
  });

  it('answers with the page as it was read', async () => {
    readArticleKept.mockResolvedValue({ url: 'https://post.test/a', host: 'post.test', ok: true, access: 'open', blocks: [{ type: 'p', text: 'Hi' }] });
    expect((await ask({ url: 'https://post.test/a' })).body).toMatchObject({ ok: true, blocks: [{ text: 'Hi' }] });
    expect(findOpenCoverage).not.toHaveBeenCalled();
  });

  it('a fault says only that the page was not reached', async () => {
    readArticleKept.mockRejectedValue(new Error('connect ECONNREFUSED 10.1.2.3:443 KEY_NAME'));
    const { status, body } = await ask({ url: 'https://post.test/a' });
    expect(status).toBe(200);
    expect(body).toEqual({ url: 'https://post.test/a', host: '', blocks: [], ok: false, access: 'unreachable', reason: 'fetch_failed' });
  });

  it('want=glance reads the page itself and uses no other service', async () => {
    readArticleKept.mockResolvedValue({ url: 'https://post.test/a', host: 'post.test', ok: true, access: 'open', blocks: [] });
    await ask({ url: 'https://post.test/a' });
    await ask({ url: 'https://post.test/a', want: 'glance' });
    expect(readArticleKept.mock.calls).toEqual([['https://post.test/a'], ['https://post.test/a', undefined, { allowJina: false }]]);
  });

  it('want=coverage finds the same story elsewhere, from what the reader knows about it', async () => {
    findOpenCoverage.mockResolvedValue([{ title: 'Same story', url: 'https://wire.test/1', ready: true }]);
    const { body } = await ask({ url: 'https://post.test/a', want: 'coverage', title: 'A headline', source: 'Post', published: '2026-12-30T08:00:00Z', lang: 'fr' });
    expect(body).toEqual({ url: 'https://post.test/a', others: [{ title: 'Same story', url: 'https://wire.test/1', ready: true }] });
    expect(findOpenCoverage).toHaveBeenCalledWith({ url: 'https://post.test/a', title: 'A headline', source: 'Post', publishedAt: '2026-12-30T08:00:00Z', lang: 'fr' });
    expect(readArticleKept).not.toHaveBeenCalled();
  });
});
