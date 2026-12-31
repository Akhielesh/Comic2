// @vitest-environment node
// The worker that takes other people's files apart (services/reader/reader.worker.ts) runs our code and reaches nothing.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createOnRequest } from '../../functions/_middleware';
import { READER_WORKER_CSP, READER_WORKER_FILE } from '../../services/reader/workerPolicy';

const APP = fileURLToPath(new URL('../..', import.meta.url));
const ASSETS = path.join(APP, 'dist/assets');
const go = (pathname: string, body = 'export {};', type = 'application/javascript') =>
  createOnRequest({ streamHostOn: false })({ request: new Request(`https://dreamstreamstudio.ai${pathname}`), next: async () => new Response(body, { status: 200, headers: { 'content-type': type } }), env: {} as never });

describe('the reader\'s worker', () => {
  it('is served with a policy that lets it load our parsers and nothing else', async () => {
    const res = await go('/assets/reader.worker-B1x9_-Qe.js');
    expect(res.headers.get('content-security-policy')).toBe(READER_WORKER_CSP);
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(READER_WORKER_CSP).toMatch(/^default-src 'none'; script-src 'self';/);
    expect(READER_WORKER_CSP).not.toMatch(/connect-src|unsafe|https?:|blob:|data:|\*/);
  });

  it('no other build file gets it, and a worker that is gone is a 404 nobody keeps', async () => {
    for (const name of ['App-B1x9k2Qe.js', 'yamnet.worker-B1x9k2Qe.js', 'xreader.worker-B1x9k2Qe.js']) expect((await go(`/assets/${name}`)).headers.get('content-security-policy')).not.toBe(READER_WORKER_CSP);
    const gone = await go('/assets/reader.worker-B1x9k2Qe.js', '<!doctype html>', 'text/html');
    expect([gone.status, gone.headers.get('cache-control')]).toEqual([404, 'no-store']);
  });

  it('the file keeps the name the policy knows', () => {
    expect(readFileSync(path.join(APP, 'services/reader/readerClient.ts'), 'utf8')).toContain("new URL('./reader.worker.ts', import.meta.url)");
    if (!existsSync(ASSETS)) return;
    const built = readdirSync(ASSETS).filter((f) => f.startsWith('reader.worker'));
    for (const f of built) expect(READER_WORKER_FILE.test(`/assets/${f}`), f).toBe(true);
  });
});
