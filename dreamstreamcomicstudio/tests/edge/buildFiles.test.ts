// @vitest-environment node
/** The app's own build files on the main site: kept for a year when they exist, a 404 nobody keeps when they are gone. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createOnRequest } from '../../functions/_middleware';

const get = async (path: string, answer: () => Response, host = 'dreamstreamstudio.ai', method = 'GET') => {
  const next = vi.fn(async () => answer());
  const res = await createOnRequest({ streamHostOn: true })({ request: new Request(`https://${host}${path}`, { method, headers: { 'user-agent': 'HeadlessChrome' } }), next, env: {} as never });
  return { res, next };
};
const js = () => new Response('export const a = 1;', { headers: { 'content-type': 'application/javascript', 'cache-control': 'public, max-age=14400, must-revalidate', 'access-control-allow-origin': '*' } });
const spaPage = () => new Response('<!doctype html><title>DreamStream</title>', { headers: { 'content-type': 'text/html; charset=utf-8' } });

describe('/assets on the main site', () => {
  it('a file that exists is kept for a year, whole, for any client', async () => {
    const { res } = await get('/assets/ComicStudio-B1x9k2Qe.js', js);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toBe('application/javascript');
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await res.text()).toBe('export const a = 1;');
  });

  it('a revalidation passes through', async () => {
    const { res } = await get('/assets/ComicStudio-B1x9k2Qe.js', () => new Response(null, { status: 304, headers: { etag: '"x"' } }));
    expect(res.status).toBe(304);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('a file that is gone is a 404 nobody keeps, never the app’s page with a 200', async () => {
    const { res } = await get('/assets/ComicStudio-0ldBu1ld.js', spaPage);
    expect(res.status).toBe(404);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
    expect(await res.text()).toBe('Not found');
  });

  it('a file whose name says nothing about its contents keeps the asset server’s own caching', async () => {
    for (const path of ['/assets/logo.png', '/assets/comic-sample/last-tram-page-1-1200.webp']) {
      const { res } = await get(path, () => new Response('picture', { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=14400, must-revalidate' } }));
      expect(res.headers.get('cache-control'), path).toBe('public, max-age=14400, must-revalidate');
    }
  });

  it('is served in place on the hosts whose pages move: an open tab there still gets its files', async () => {
    const { res, next } = await get('/assets/ComicStudio-B1x9k2Qe.js', js, 'www.dreamstreamstudio.ai');
    expect(res.status).toBe(200);
    expect(next).toHaveBeenCalledOnce();
  });

  it('_routes.json sends /assets through the middleware, and _headers sets no caching for it', () => {
    const read = (file: string) => readFileSync(path.join(fileURLToPath(new URL('../..', import.meta.url)), 'public', file), 'utf8');
    expect((JSON.parse(read('_routes.json')) as { exclude: string[] }).exclude).not.toContain('/assets/*');
    expect(read('_headers').split('\n').filter((line) => line.startsWith('/assets'))).toEqual([]);
  });
});
