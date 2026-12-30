#!/usr/bin/env node
// Proves that the engine's commands draw the web's page: every case of comics.ts (letters) and pages.ts (whole pages), drawn
// in Chromium by the web's own renderers and from the commands, compared pixel by pixel.
//
//   node apple/ComicStudio/lettering/proof/prove.mjs [folder with node_modules] [folder for the pictures] [folder for fixtures]
//
// ONLY_WHOLE=1 leaves the letters out. The app's tests read six of the letter fixtures and six of the whole pages
// (Tests/ComicKitTests/Fixtures/letters-….json and pages-….json and, for a Mac, the web's pictures of them and what is on
// them in Tests/LetteringTests/Pictures): copy those again after a change.
//
// It needs esbuild and Playwright's Chromium (CHROMIUM names another browser). It runs the engine and the typefaces as
// the app ships them. A page fails when more than 1 in 5 000 of its pixels are more than 16 of 255 off: the smoothing of
// an edge may differ by a hair, a balloon or a letter may not. pages.ts names the four pages that may differ in more edges.
//
// It also asks where each line stands (places.ts): every line has a place, its balloon as the web draws it alone and without
// a tail reaches beyond it by no more than its shadow, and the place is no larger than the balloon by more than a hair.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '../..');
const web = resolve(app, '../../dreamstreamcomicstudio');
const tools = resolve(process.argv[2] ?? web);
const [pictures, fixtures] = [process.argv[3], process.argv[4]].map((path) => path && path !== '-' && resolve(path));
const need = createRequire(join(tools, 'package.json'));
const esbuild = need('esbuild');
const { chromium } = need('playwright');

const shipped = join(app, 'ComicStudio/Lettering');
const faces = JSON.parse(readFileSync(join(shipped, 'LetterFaces.json'), 'utf8'));
const archive = readFileSync(join(shipped, 'LetterFaces.zip'));
const css = faces.faces.map(
  (f, i) =>
    `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.italic ? 'italic' : 'normal'};src:url(/face/${i});` +
    `unicode-range:${faces.slices[f.slice].map(([a, b]) => `U+${a.toString(16)}-${b.toString(16)}`).join(',')}}`
);
// Other scripts: the app uses the system's faces, the browser here the web's.
const fontsource = join(tools, 'node_modules/@fontsource');
for (const name of readdirSync(fontsource).filter((n) => n.startsWith('noto-')))
  for (const weight of [400, 500, 600, 700, 800, 900]) {
    try {
      css.push(readFileSync(join(fontsource, name, `${weight}.css`), 'utf8').replace(/url\(\.\//g, `url(/noto/${name}/`));
    } catch {
      // This one has no such weight.
    }
  }

const script = await esbuild.build({
  entryPoints: [join(here, 'page.ts')], bundle: true, write: false, format: 'iife', tsconfigRaw: { compilerOptions: { jsx: 'react' } },
  define: { 'import.meta.env': '{}' }, logOverride: { 'empty-import-meta': 'silent' },
  plugins: [{ name: 'none', setup: (b) => { b.onResolve({ filter: /^(@fontsource|react)/ }, (a) => ({ path: a.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {}' })); } }]
});
const html = `<!doctype html><meta charset="utf-8"><style>${css.join('\n')}</style><script>${readFileSync(join(shipped, 'LetteringEngine.txt'), 'utf8')}</script><script>${script.outputFiles[0].text}</script>`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
let failed = 0;
/** In units of a page 1000 wide. Words without an outline are measured by the size of their letters, not by their ink. */
const OVER = 5;
const LOOSE = 5;
const LOOSE_WORDS = 30;
const most = { over: 0, loose: 0, words: 0, lines: 0 };
const checkPlaces = (name, lines) => {
  for (const { line, isOutlined, over, loose } of lines) {
    if (isOutlined) most.loose = Math.max(most.loose, loose);
    else most.words = Math.max(most.words, loose);
    most.over = Math.max(most.over, over);
    most.lines += 1;
    if (over <= OVER && loose <= (isOutlined ? LOOSE : LOOSE_WORDS)) continue;
    failed += 1;
    console.log(`FAIL ${name}: the place of ${line} is ${over.toFixed(1)} too small and ${loose.toFixed(1)} too large`);
  }
};
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.log('page:', error.message));
  await page.route('**/*', (route) => {
    const { pathname } = new URL(route.request().url());
    const [, kind, ...rest] = pathname.split('/');
    if (kind === 'face') {
      const f = faces.faces[Number(rest[0])];
      return route.fulfill({ body: inflateRawSync(archive.subarray(f.at, f.at + f.size)), contentType: 'font/ttf' });
    }
    if (kind === 'noto') return route.fulfill({ path: join(fontsource, ...rest), contentType: 'font/woff2' });
    return kind === '' ? route.fulfill({ body: html, contentType: 'text/html' }) : route.fulfill({ status: 404 });
  });
  await page.goto('http://proof.test/');
  for (const folder of [pictures, fixtures]) if (folder) mkdirSync(folder, { recursive: true });
  const save = (folder, name, url) =>
    writeFileSync(join(folder, `${name}.${/^data:image\/(\w+)/.exec(url)[1]}`), Buffer.from(url.split(',')[1], 'base64'));
  const letters = process.env.ONLY_WHOLE ? [] : await page.evaluate(() => Proof.names);
  const wholes = await page.evaluate(() => Proof.wholeNames);
  for (const name of letters) {
    for (const width of [1206, 640]) {
      const got = await page.evaluate(([n, w, p]) => Proof.compare(n, w, p), [name, width, !!pictures && width === 1206]);
      const bad = got.far > got.pixels / 5_000 || !got.inked;
      failed += bad ? 1 : 0;
      console.log(
        `${bad ? 'FAIL' : 'ok  '} ${name} ${width}px: ${got.differ} of ${got.pixels} differ (${got.inked} lettered), ${got.far} by more than 16, most ${got.most}; ` +
          `${Object.entries(got.kinds).map(([k, n]) => `${n} ${k}`).join(', ')}; ${got.bytes} bytes`
      );
      if (got.web) for (const which of ['web', 'mine']) save(pictures, `${name}.${which}`, got[which]);
    }
    checkPlaces(name, await page.evaluate((n) => Proof.places(n), name));
  }
  for (const { name, limit } of wholes) {
    for (const width of [1206, 640]) {
      const got = await page.evaluate(([n, w, p]) => Proof.compareWhole(n, w, p), [name, width, !!pictures && width === 1206]);
      const pixels = got.width * got.height;
      const bad = got.far > pixels * limit || got.height !== got.asked;
      failed += bad ? 1 : 0;
      console.log(
        `${bad ? 'FAIL' : 'ok  '} ${name} ${got.width}x${got.height}: ${got.differ} of ${pixels} differ, ${got.far} by more than 16` +
          `${limit > 1 / 5_000 ? ' (its edges may)' : ''}, most ${got.most}${got.height === got.asked ? '' : `; the engine says ${got.asked} high`}`
      );
      checkPlaces(`${name} ${width}px`, got.lines);
      if (got.web) for (const which of ['web', 'mine']) save(pictures, `${name}.${which}`, got[which]);
    }
  }
  if (fixtures) {
    for (const name of letters) {
      writeFileSync(join(fixtures, `${name}.json`), JSON.stringify(await page.evaluate((n) => Proof.answerOf(n), name)));
      save(fixtures, name, await page.evaluate((n) => Proof.pictureOf(n), name));
    }
    for (const { name } of wholes) {
      const { json, picture } = await page.evaluate((n) => Proof.wholeFixture(n), name);
      writeFileSync(join(fixtures, `pages-${name}.json`), JSON.stringify(json));
      save(fixtures, `pages-${name}`, picture);
    }
    for (const [name, url] of Object.entries(await page.evaluate(() => Proof.wholeFixturePictures()))) save(fixtures, `picture-${name}`, url);
  }
} finally {
  await browser.close();
}
console.log(
  `${most.lines} places: a balloon reaches ${most.over.toFixed(1)} of 1000 beyond its own at most, and has ${most.loose.toFixed(1)} to spare ` +
    `(${most.words.toFixed(1)} round words without an outline)`
);
console.log(failed ? `${failed} FAILED` : 'ALL THE SAME');
process.exitCode = failed ? 1 : 0;
