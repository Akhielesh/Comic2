// @vitest-environment node
/**
 * What the PDF reader fetches while it draws (services/reader/pdfAssets.ts) comes from our own origin, is the reviewed
 * bytes, and is answered by a file of the list or a 404, never by the app's page. The same promises as the Python
 * runtime's (pyodideRuntime.test.ts), whose serving code it shares.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createOnRequest, serveBuildFile } from '../../functions/_middleware';
import { PACKAGE_DATA_LICENCES, webNotices } from '../../scripts/notices.mjs';
import {
  PDF_ASSETS_BASE,
  PDF_ASSETS_PIN,
  PDF_ASSET_FIRST_BYTES,
  PDF_ASSET_NAMES,
  PDF_WORKER_CSP,
  PDF_WORKER_FILE,
  isPdfAssetPath,
  looksLikePdfAsset,
  pdfAssetAt,
  pdfAssetSource,
  pdfAssetType
} from '../../services/reader/pdfAssets';
import viteConfig, { pdfAssets, pdfAssetsMiddleware, readPinnedPdfAssets } from '../../vite.config';

const APP = fileURLToPath(new URL('../..', import.meta.url));
const DIST = path.join(APP, 'dist');
const PAGE = '<!DOCTYPE html><html><body><div id="root"></div></body></html>';
const HUMAN = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const read = (name: string) => readFileSync(path.join(APP, pdfAssetSource(name)));
const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const SAMPLES = ['cmaps/UniJIS-UTF16-H.bcmap', 'standard_fonts/FoxitSerif.pfb', 'standard_fonts/LiberationSans-Regular.ttf', 'wasm/openjpeg.wasm', 'wasm/jbig2_nowasm_fallback.js'];

describe('the pin', () => {
  it('is what is installed: the version, every file, and one hash over them all', () => {
    const files = readPinnedPdfAssets({ root: APP });
    expect(files.map((f) => f.name)).toEqual(PDF_ASSET_NAMES);
    expect(JSON.parse(readFileSync(path.join(APP, 'node_modules/pdfjs-dist/package.json'), 'utf8')).version).toBe(PDF_ASSETS_PIN.version);
    const pkg = JSON.parse(readFileSync(path.join(APP, 'package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(pkg.dependencies['pdfjs-dist'].replace(/^[\^~]/, '')).toBe(PDF_ASSETS_PIN.version);
  });

  it('holds every character map of the package, and neither its script engine nor its GPL fonts', () => {
    const maps = readdirSync(path.join(APP, 'node_modules/pdfjs-dist/cmaps')).filter((f) => f.endsWith('.bcmap'));
    expect(PDF_ASSET_NAMES.filter((n) => n.startsWith('cmaps/')).length).toBe(maps.length);
    expect(PDF_ASSET_NAMES.some((n) => /quickjs|sandbox/.test(n))).toBe(false);
    for (const name of PDF_ASSET_NAMES.filter((n) => n.includes('Liberation'))) {
      const ours = read(name);
      expect(ours.toString('utf16le').length).toBeGreaterThan(0);
      expect(sha256(ours)).not.toBe(sha256(readFileSync(path.join(APP, 'node_modules/pdfjs-dist', name))));
      // The name table says which licence: "SIL Open Font License", in UTF-16BE.
      expect(ours.includes(Buffer.from('SIL Open Font License', 'utf16le').swap16()), name).toBe(true);
    }
  });

  it('a changed byte, a missing file or another version stops the build, saying what differs', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'pdf-assets-'));
    try {
      for (const name of PDF_ASSET_NAMES) {
        const to = path.join(root, pdfAssetSource(name));
        mkdirSync(path.dirname(to), { recursive: true });
        cpSync(path.join(APP, pdfAssetSource(name)), to);
      }
      const pkg = path.join(root, 'node_modules/pdfjs-dist/package.json');
      writeFileSync(pkg, JSON.stringify({ version: PDF_ASSETS_PIN.version }));
      expect(readPinnedPdfAssets({ root })).toHaveLength(PDF_ASSETS_PIN.files);
      const one = path.join(root, pdfAssetSource('cmaps/V.bcmap'));
      const was = readFileSync(one);
      writeFileSync(one, Buffer.concat([was.subarray(0, -1), Buffer.from([was[was.length - 1] ^ 1])]));
      expect(() => readPinnedPdfAssets({ root })).toThrow(/not the pinned ones[\s\S]*sha256 [0-9a-f]{64}; pinned/);
      writeFileSync(one, PAGE);
      expect(() => readPinnedPdfAssets({ root })).toThrow('cmaps/V.bcmap: does not start like the file it should be');
      rmSync(one);
      expect(() => readPinnedPdfAssets({ root })).toThrow('cmaps/V.bcmap: missing');
      writeFileSync(one, was);
      writeFileSync(pkg, JSON.stringify({ version: '9.9.9' }));
      expect(() => readPinnedPdfAssets({ root })).toThrow('installed pdfjs-dist@9.9.9');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('knows each file by its first bytes', () => {
    const page = new TextEncoder().encode(PAGE);
    for (const name of PDF_ASSET_NAMES) {
      const bytes = read(name);
      expect(looksLikePdfAsset(name, bytes.subarray(0, PDF_ASSET_FIRST_BYTES)), name).toBe(true);
      expect(looksLikePdfAsset(name, bytes.subarray(0, 2)), name).toBeNull();
      expect(looksLikePdfAsset(name, bytes.subarray(0, 2), true), name).toBe(false);
      expect(looksLikePdfAsset(name, page), name).toBe(false);
      expect(pdfAssetType(name)).toMatch(/^(application\/octet-stream|font\/ttf|application\/wasm|text\/javascript; charset=utf-8)$/);
    }
  });

  it('claims the whole folder and names only its own files', () => {
    for (const p of ['/pdfjs', '/pdfjs/', '/PDFJS/x', '/pdfjs%2Fcmaps', '//pdfjs/1/x', '\\pdfjs\\x']) expect(isPdfAssetPath(p), p).toBe(true);
    for (const p of ['/', '/pdfjsx', '/assets/pdf.worker.min-abcdefgh.mjs', '/chat/pdfjs']) expect(isPdfAssetPath(p), p).toBe(false);
    expect(pdfAssetAt(`${PDF_ASSETS_BASE}cmaps/V.bcmap`)).toBe('cmaps/V.bcmap');
    for (const p of [PDF_ASSETS_BASE, `${PDF_ASSETS_BASE}cmaps/../wasm/jbig2.wasm`, `${PDF_ASSETS_BASE}wasm/quickjs-eval.wasm`, '/pdfjs/1.0.0/cmaps/V.bcmap', `${PDF_ASSETS_BASE}CMAPS/V.bcmap`]) expect(pdfAssetAt(p), p).toBeNull();
  });

  it('the notices print the licences that lie beside the files we copy', () => {
    const text = webNotices({ packages: [{ key: 'node_modules/pdfjs-dist', name: 'pdfjs-dist', version: PDF_ASSETS_PIN.version, licence: 'Apache-2.0' }] }, { root: APP });
    for (const words of ['Copyright 1990-2009 Adobe Systems Incorporated', 'Universite catholique de Louvain', 'PDFium Authors', 'Liberation Sans@2.1.5']) expect(text, words).toContain(words);
    expect(text).not.toContain('LIMITED PRODUCT WARRANTY');
    for (const file of PACKAGE_DATA_LICENCES['pdfjs-dist']) expect(existsSync(path.join(APP, 'node_modules/pdfjs-dist', file)), file).toBe(true);
  });
});

describe('dev, preview and the build', () => {
  const run = (mw: ReturnType<typeof pdfAssetsMiddleware>, url: string, method = 'GET') => {
    const out = { status: 0, headers: {} as Record<string, string>, body: undefined as Buffer | string | undefined, passed: false };
    const res = {
      set statusCode(v: number) {
        out.status = v;
      },
      setHeader: (n: string, v: string) => void (out.headers[n.toLowerCase()] = v),
      end: (b?: Buffer | string) => void (out.body = b)
    } as unknown as ServerResponse;
    mw({ url, method } as IncomingMessage, res, () => void (out.passed = true));
    return out;
  };

  it('answers a file of the list with its type, and everything else under the folder with a 404', () => {
    const mw = pdfAssetsMiddleware(read);
    for (const name of SAMPLES) {
      const res = run(mw, `${PDF_ASSETS_BASE}${name}?x=1`);
      expect(res.status, name).toBe(200);
      expect(res.headers).toMatchObject({ 'content-type': pdfAssetType(name), 'cache-control': 'public, max-age=31536000, immutable', 'cross-origin-resource-policy': 'same-origin', 'x-content-type-options': 'nosniff' });
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(sha256(res.body as Buffer)).toBe(sha256(read(name)));
      expect(run(mw, `${PDF_ASSETS_BASE}${name}`, 'HEAD').body).toBeUndefined();
    }
    for (const url of ['/pdfjs/', `${PDF_ASSETS_BASE}cmaps/nope.bcmap`, `${PDF_ASSETS_BASE}wasm/quickjs-eval.js`]) expect(run(mw, url)).toMatchObject({ status: 404, body: 'Not found', passed: false });
    expect(run(mw, '/index.html').passed).toBe(true);
    for (const bad of [() => Buffer.from(PAGE), () => new Error('changed')]) expect(run(pdfAssetsMiddleware(bad), `${PDF_ASSETS_BASE}cmaps/V.bcmap`).status).toBe(500);
  });

  it('the app build uses it, in the main bundle only', () => {
    const config = (viteConfig as unknown as (env: { mode: string; command: string }) => { plugins: { name?: string }[]; worker: { plugins: () => { name?: string }[] } })({ mode: 'production', command: 'build' });
    expect(config.plugins.flat().map((p) => p?.name)).toContain(pdfAssets().name);
    expect(config.worker.plugins().map((p) => p?.name)).not.toContain(pdfAssets().name);
  });
});

describe('production', () => {
  const handler = createOnRequest({ streamHostOn: false });
  const go = (pathname: string, next: () => Promise<Response>) => handler({ request: new Request(`https://dreamstreamstudio.ai${pathname}`, { headers: { 'user-agent': HUMAN } }), next, env: {} as never });
  const page = () => vi.fn(async () => new Response(PAGE, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));

  it('serves a checked file with its own headers, for our own origin only', async () => {
    for (const name of SAMPLES) {
      const res = await go(`${PDF_ASSETS_BASE}${name}`, async () => new Response(new Uint8Array(read(name)), { status: 200, headers: { 'content-type': 'application/x-other', 'access-control-allow-origin': '*' } }));
      expect(res.status, name).toBe(200);
      expect(res.headers.get('content-type')).toBe(pdfAssetType(name));
      expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(res.headers.get('cross-origin-resource-policy')).toBe('same-origin');
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
      expect(sha256(new Uint8Array(await res.arrayBuffer()))).toBe(sha256(read(name)));
    }
  });

  it('a missing file is a 404 nobody keeps, not the app', async () => {
    for (const p of [`${PDF_ASSETS_BASE}cmaps/V.bcmap`, `${PDF_ASSETS_BASE}cmaps/nope.bcmap`, '/pdfjs/1.0.0/cmaps/V.bcmap', '/pdfjs']) {
      const res = await go(p, page());
      expect([res.status, res.headers.get('cache-control'), await res.text()], p).toEqual([404, 'no-store', 'Not found']);
    }
  });

  it('the worker that reads a PDF may run its code and reach nothing; other build files are left alone', async () => {
    const file = async () => new Response('export {};', { status: 200, headers: { 'content-type': 'application/javascript' } });
    const worker = await serveBuildFile(new URL('https://x.test/assets/pdf.worker.min-B1x9k2Qe.mjs'), file);
    expect(worker.headers.get('content-security-policy')).toBe(PDF_WORKER_CSP);
    expect(PDF_WORKER_CSP).toContain("default-src 'none'");
    expect(PDF_WORKER_CSP).not.toMatch(/connect-src|unsafe-eval'(?<!wasm-unsafe-eval')|unsafe-inline|https?:/);
    expect((await serveBuildFile(new URL('https://x.test/assets/App-B1x9k2Qe.js'), file)).headers.get('content-security-policy')).toBeNull();
    expect(PDF_WORKER_FILE.test('/assets/pdf.worker.min-B1x9_-Qe.mjs')).toBe(true);
  });

  it('no static rule labels the folder behind the function', () => {
    const rules = readFileSync(path.join(APP, 'public/_headers'), 'utf8').split('\n').filter((l) => /^\//.test(l));
    expect(rules.filter((l) => /^\/(pdfjs|\*?$)/.test(l) && l !== '/*')).toEqual([]);
    const routes = JSON.parse(readFileSync(path.join(APP, 'public/_routes.json'), 'utf8')) as { exclude: string[] };
    expect(routes.exclude.filter((r) => r.startsWith('/pdfjs') || r === '/*')).toEqual([]);
  });

  it.skipIf(!existsSync(path.join(DIST, 'pdfjs')))('the built site carries exactly these bytes, and a worker the policy knows', () => {
    for (const name of PDF_ASSET_NAMES) expect(sha256(readFileSync(path.join(DIST, PDF_ASSETS_BASE, name))), name).toBe(sha256(read(name)));
    const workers = readdirSync(path.join(DIST, 'assets')).filter((f) => f.startsWith('pdf.worker'));
    expect(workers.length).toBeGreaterThan(0);
    for (const f of workers) expect(PDF_WORKER_FILE.test(`/assets/${f}`), f).toBe(true);
  });
});

afterAll(() => vi.restoreAllMocks());
