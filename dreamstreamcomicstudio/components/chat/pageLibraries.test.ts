// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Rollup } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importsIn, PAGE_MODULES, pageModule } from '../../shared/pageModules';
import { isWholePage, webPageTitle } from '../../shared/websitePage';
import { smallPageModules } from '../../vite.config';
import { SAMPLE_SCENE } from './gallery/sampleScene';

const ROOT = path.resolve(__dirname, '../..');
const page = (code: string, before = ''): string =>
  `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>A cube in a <script></title>\n</head>\n<body>\n<!-- a <script> goes below -->\n${before}<script type="module">\n${code}\n</script>\n</body>\n</html>`;
const CUBE = "import * as THREE from 'three';\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js';\nconst island = new THREE.Scene();";

const MAP = /<script type="importmap">([\s\S]*?)<\/script>/;
const mapOf = (html: string): Record<string, string> => JSON.parse(MAP.exec(html)![1]).imports;
const codeOf = (address: string): string => decodeURIComponent(address.slice('data:text/javascript,'.length));
const lineOf = (html: string, text: string): number => html.split('\n').findIndex((line) => line.includes(text));

let folder: string;
beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), 'page-modules-')); vi.resetModules(); });
afterEach(() => { rmSync(folder, { recursive: true, force: true }); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Runs the code a page carries, each name leading to what the page's own map holds for it and nowhere else. */
const run = async (html: string): Promise<Record<string, Record<string, unknown>>> => {
  const map = mapOf(html);
  for (const [name, address] of Object.entries(map)) {
    const file = path.join(folder, 'node_modules', name.includes('/') ? name : `${name}/index.js`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, codeOf(address));
    if (!name.includes('/')) writeFileSync(path.join(path.dirname(file), 'package.json'), '{"type":"module","main":"index.js"}');
  }
  const start = path.join(folder, 'page.mjs');
  writeFileSync(start, Object.keys(map).map((name, i) => `import * as m${i} from '${name}';`).join('') + `export default { ${Object.keys(map).map((name, i) => `'${name}': m${i}`).join(', ')} };`);
  return (await import(/* @vite-ignore */ pathToFileURL(start).href)).default;
};

describe('the modules a page may import', () => {
  it('knows a module by its name and by its address on another site', () => {
    const orbit = 'three/addons/controls/OrbitControls.js';
    for (const name of PAGE_MODULES) expect(pageModule(name)).toBe(name);
    expect(pageModule('three/examples/jsm/controls/OrbitControls.js')).toBe(orbit);
    expect(pageModule('https://unpkg.com/three@0.160.0/build/three.module.js')).toBe('three');
    expect(pageModule('https://cdn.jsdelivr.net/npm/three@0.170/+esm')).toBe('three');
    expect(pageModule('https://esm.sh/three@0.165.0?bundle')).toBe('three');
    expect(pageModule('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/controls/OrbitControls.js')).toBe(orbit);
    for (const other of ['gsap', 'three-mesh-bvh', './three.js', 'three/addons/loaders/GLTFLoader.js', 'https://unpkg.com/three-stdlib@2/index.js']) expect(pageModule(other), other).toBeUndefined();
  });

  it('leaves releases alone whose lights ours would turn dark', () => {
    expect(pageModule('https://cdn.skypack.dev/three@0.129.0')).toBeUndefined();
    expect(pageModule('https://unpkg.com/three@0.152.2/examples/jsm/controls/OrbitControls.js')).toBeUndefined();
    expect(pageModule('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js')).toBeUndefined();
  });
});

describe('a page that imports three.js', () => {
  it('carries what it imports and what that needs, and nothing else', async () => {
    const { usesPageLibrary, withPageLibraries } = await import('./pageLibraries');
    expect(usesPageLibrary(page(CUBE))).toBe(true);
    const out = await withPageLibraries(page(CUBE));
    expect(Object.keys(mapOf(out)).sort()).toEqual(['three', 'three.core.js', 'three/addons/controls/OrbitControls.js']);
    expect(Object.values(mapOf(out)).every((address) => address.startsWith('data:'))).toBe(true);
  });

  it('keeps its lines, its charset near the top and its own code', async () => {
    const { withPageLibraries } = await import('./pageLibraries');
    const before = page(CUBE);
    const out = await withPageLibraries(before);
    expect(out.replace(MAP, '')).toBe(before);
    expect(lineOf(out, 'const island')).toBe(lineOf(before, 'const island'));
    expect(out.indexOf('<meta charset')).toBeLessThan(200);
    // In front of the first real script, not inside the title or the comment that mention one.
    expect(out).toContain('goes below -->\n<script type="importmap">');
  });

  it('is left as it is without an import of ours', async () => {
    const { usesPageLibrary, withPageLibraries } = await import('./pageLibraries');
    for (const other of [page("console.log('three')"), page("import gsap from 'https://esm.sh/gsap';"), page("import * as THREE from 'https://esm.sh/three@0.128.0';")]) {
      expect(usesPageLibrary(other)).toBe(false);
      expect(await withPageLibraries(other)).toBe(other);
    }
  });

  it('gets our copy where it named one on another site', async () => {
    const { withPageLibraries } = await import('./pageLibraries');
    const cdn = 'https://unpkg.com/three@0.160.0';
    const own = `<script type="importmap">\n{ "imports": { "three": "${cdn}/build/three.module.js", "orbit": "${cdn}/examples/jsm/controls/OrbitControls.js", "gsap": "https://esm.sh/gsap" } }\n</script>\n`;
    const before = page("import { Scene } from 'three';\nimport { OrbitControls } from 'orbit';\nimport { Pass } from 'https://esm.sh/three@0.160.0';\nconst island = new Scene();", own);
    const out = await withPageLibraries(before);
    expect(out.match(/type="importmap"/g)).toHaveLength(1);
    expect(lineOf(out, 'const island')).toBe(lineOf(before, 'const island'));
    const { gsap, ...ours } = mapOf(out);
    expect(gsap).toBe('https://esm.sh/gsap');
    expect(Object.values(ours).every((address) => address.startsWith('data:'))).toBe(true);
    // One three.js, however many names it goes by.
    expect(codeOf(ours.orbit)).toBe("export * from 'three/addons/controls/OrbitControls.js'");
    expect(codeOf(ours['https://esm.sh/three@0.160.0'])).toBe("export * from 'three'");
  });

  it('looks only at the import map a browser would read', async () => {
    const { withPageLibraries } = await import('./pageLibraries');
    const before = page(CUBE, '<!-- <script type="importmap">{"imports":{"three":"./old.js"}}</script> -->\n<script>const a = 1;</script>\n<script type=\'importmap\'>{"imports":{"gsap":"https://esm.sh/gsap"}}</script >\n');
    const out = await withPageLibraries(before);
    expect(out).toContain('"three":"./old.js"');
    expect(mapOf(out.slice(out.indexOf('-->\n<script type="importmap">'))).gsap).toBe('https://esm.sh/gsap');
    expect(out).toContain('</script><script>const a = 1;</script>\n\n<script type="module">');
  });

  it('is read once from front to back, whatever stands in it', async () => {
    const { usesPageLibrary, withPageLibraries } = await import('./pageLibraries');
    await withPageLibraries(page(CUBE));
    for (const part of ['<script', '<script ', '<script type=importmap>', '<script></script ', '<!--', '<title', '<title>', '<p ']) {
      const long = part.repeat(Math.ceil(200_000 / part.length));
      const started = performance.now();
      usesPageLibrary(`<!doctype html>${long}`);
      await withPageLibraries(`<!doctype html><script type="module">import 'three'</script>${long}`);
      expect(performance.now() - started, part).toBeLessThan(1_000);
    }
  });

  const EVERYTHING = page(PAGE_MODULES.map((name) => `import '${name}';`).join('\n'));

  it('can run every module on the list', async () => {
    const { withPageLibraries } = await import('./pageLibraries');
    const made = await run(await withPageLibraries(EVERYTHING));
    for (const name of PAGE_MODULES) expect(Object.keys(made[name]).length, name).toBeGreaterThan(0);
    const THREE = made.three as unknown as { Mesh: new (g: unknown) => { isMesh: boolean }; BoxGeometry: new () => unknown };
    expect(new THREE.Mesh(new THREE.BoxGeometry()).isMesh).toBe(true);
  });

  it('runs just as well with the smaller copies of a build, and asks for each file once', async () => {
    vi.stubEnv('DEV', false);
    const small = smallPageModules().generateBundle as (o: unknown, bundle: Rollup.OutputBundle) => Promise<void>;
    let fails = true;
    const ask = vi.fn(async (url: string) => {
      if (fails) return new Response('', { status: 503 });
      const name = url.replace(/^\/|\?.*/g, '');
      const file = { type: 'asset', fileName: path.basename(name), originalFileNames: [name], source: readFileSync(path.join(ROOT, name)) } as unknown as Rollup.OutputAsset;
      await small({}, { [name]: file });
      return new Response(file.source as string);
    });
    vi.stubGlobal('fetch', ask);
    const { withPageLibraries } = await import('./pageLibraries');
    await expect(withPageLibraries(EVERYTHING)).rejects.toThrow('did not load');
    fails = false;
    ask.mockClear();
    const out = await withPageLibraries(EVERYTHING);
    expect(await withPageLibraries(EVERYTHING)).toBe(out);
    const asked = ask.mock.calls.map(([url]) => url);
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked.length).toBe(Object.keys(mapOf(out)).length);
    expect(out.length).toBeLessThan(1_000_000);
    expect(codeOf(mapOf(out).three)).toMatch(/^\/\*\*\s+\* @license/);
    expect(Object.keys((await run(out)).three).length).toBeGreaterThan(400);
  });
});

describe('the sample scene', () => {
  it('is a whole page of its own that asks nothing from elsewhere', () => {
    expect(isWholePage(SAMPLE_SCENE)).toBe(true);
    expect(webPageTitle(SAMPLE_SCENE)).toBe('Last Light at Gannet Rock');
    expect(importsIn(SAMPLE_SCENE).every((name) => PAGE_MODULES.includes(name))).toBe(true);
    expect(SAMPLE_SCENE).not.toMatch(/https?:/);
    expect(SAMPLE_SCENE).toMatch(/prefers-reduced-motion/);
  });
});
