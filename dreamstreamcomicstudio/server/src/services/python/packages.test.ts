// @vitest-environment node
// The wheels in server/assets/python are the ones listed, byte for byte, and everything they need can be found.
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { fetchPackages, SHIPPED_WHEELS, WITHHELD_IMPORTS, WITHHELD_PACKAGES, wheelDir, wheelsForWorker } from './packages.js';

const dir = wheelDir()!;
const app = (rel: string) => readFileSync(path.resolve(rel), 'utf8');
const lock = JSON.parse(readFileSync(path.join(path.dirname(createRequire(import.meta.url).resolve('pyodide')), 'pyodide-lock.json'), 'utf8')) as {
  packages: Record<string, { imports: string[] }>;
};

describe('the Python packages the app ships', () => {
  it('every listed wheel is there with its hash, and nothing else is', () => {
    for (const w of SHIPPED_WHEELS) expect(createHash('sha256').update(readFileSync(path.join(dir, w.file))).digest('hex'), w.file).toBe(w.sha256);
    expect(readdirSync(dir).filter((f) => f.endsWith('.whl')).sort()).toEqual(SHIPPED_WHEELS.map((w) => w.file).sort());
    expect(wheelsForWorker()).toHaveLength(SHIPPED_WHEELS.length);
  });

  it('the notes give the same hashes', () => {
    const notes = readFileSync(path.join(dir, 'README.md'), 'utf8');
    for (const w of SHIPPED_WHEELS) expect(notes).toContain(`${w.file} |`);
    for (const w of SHIPPED_WHEELS) expect(notes).toContain(w.sha256);
  });

  it('what a wheel needs is shipped too, or in Pyodide’s own list', () => {
    const known = new Set([...SHIPPED_WHEELS.map((w) => w.name), ...Object.keys(lock.packages)]);
    for (const w of SHIPPED_WHEELS) for (const d of w.depends) expect(known.has(d), `${w.name} needs ${d}`).toBe(true);
    // Shipping one Pyodide has by itself would hide its own version.
    for (const w of SHIPPED_WHEELS) expect(lock.packages[w.name], w.name).toBeUndefined();
  });

  it('the withheld package’s imports are all named', () => {
    for (const name of WITHHELD_PACKAGES) for (const i of lock.packages[name].imports) expect(WITHHELD_IMPORTS).toContain(i);
  });

  it('the image puts them where the bundled server looks', () => {
    expect(app('Dockerfile.cloudflare')).toMatch(/^COPY server\/assets\/python \/app\/python-wheels$/m);
    expect(app('server/src/services/python/packages.ts')).toContain("path.join(HERE, 'python-wheels')");
  });
});

describe('a package that is not on disk yet', () => {
  const hash = (text: string) => createHash('sha256').update(text).digest('hex');
  it('is fetched with what it needs, and kept only when it is the listed file', async () => {
    const at = mkdtempSync(path.join(tmpdir(), 'wheels-'));
    const row = (file_name: string, sha256: string, depends: string[] = []) => ({ file_name, sha256, depends });
    writeFileSync(path.join(at, 'package.json'), '{"version":"1.2.3"}');
    writeFileSync(
      path.join(at, 'pyodide-lock.json'),
      JSON.stringify({ packages: { a: row('a.whl', hash('a.whl'), ['b', 'c']), b: row('b.whl', hash('something else')), c: row('c.whl', hash('c.whl')), pymupdf: row('fitz.whl', hash('fitz.whl')) } })
    );
    writeFileSync(path.join(at, 'c.whl'), 'here');
    const fetcher = vi.fn(async (url: string) => new Response(url.split('/').pop()!));
    await fetchPackages(['a', 'pymupdf', 'nothing', '../a', '__proto__'], fetcher as unknown as typeof fetch, at);
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual(['https://cdn.jsdelivr.net/pyodide/v1.2.3/full/a.whl', 'https://cdn.jsdelivr.net/pyodide/v1.2.3/full/b.whl']);
    expect(readdirSync(at).filter((f) => f.includes('.whl')).sort()).toEqual(['a.whl', 'c.whl']);
    rmSync(at, { recursive: true, force: true });
  });

  it('one that cannot be fetched is left for the script to report', async () => {
    const at = mkdtempSync(path.join(tmpdir(), 'wheels-'));
    await expect(fetchPackages(['numpy'], (async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch, at)).resolves.toBeUndefined();
    rmSync(at, { recursive: true, force: true });
  });
});
