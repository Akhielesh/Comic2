#!/usr/bin/env node
// Makes the app's lettering engine out of the web's own lettering code.
//
//   node apple/ComicStudio/scripts/build-lettering.mjs [folder that has esbuild]
//
// Run it after a change to any file it names (scripts/check-lettering.py says when that is needed), then
// lettering/proof/prove.mjs. The folder is dreamstreamcomicstudio unless another is given; `npm ci` there installs
// esbuild. Nothing it writes is edited by hand:
//   ComicStudio/Lettering/LetteringEngine.txt   the script the app runs (text, so Xcode copies it and does not compile it)
//   lettering/engine-manifest.json              every file it was made from, with its SHA-256, and the passage of the one
//                                               file it has only a part of

import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(app, '../..');
const web = join(repo, 'dreamstreamcomicstudio');
const tools = resolve(process.argv[2] ?? web);
const esbuild = createRequire(join(tools, 'package.json'))('esbuild');

const engine = join(app, 'ComicStudio/Lettering/LetteringEngine.txt');
const manifest = join(app, 'lettering/engine-manifest.json');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

// The web's renderer sits beside its React components and its font files. The engine draws neither.
const withoutPackages = {
  name: 'without-packages',
  setup(build) {
    build.onResolve({ filter: /^(@fontsource|react)/ }, (args) => ({ path: args.path, namespace: 'none' }));
    build.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'module.exports = {}', loader: 'js' }));
  }
};

// The shapes of a page are reckoned in the middle of the web's list of image models. The list is no business of a page's,
// and it changes often, so the engine gets that passage alone, up to the next heading.
const models = join(web, 'shared/comic/models.ts');
const passage = /^\/\/ ── Aspect checks[^]*?(?=^\/\/ ── )/m.exec(readFileSync(models, 'utf8'))?.[0].trimEnd();
if (!passage) throw new Error('models.ts has no passage about aspects any more. Find where the web reckons them now.');
const withoutModels = {
  name: 'without-models',
  setup(build) {
    build.onLoad({ filter: /[\\/]shared[\\/]comic[\\/]models\.ts$/ }, () => ({ contents: passage, loader: 'ts' }));
  }
};

const result = await esbuild.build({
  entryPoints: [join(app, 'lettering/entry.ts')],
  absWorkingDir: repo,
  bundle: true,
  write: false,
  metafile: true,
  format: 'iife',
  globalName: 'Letters',
  // The oldest system the app runs on.
  target: 'safari17',
  charset: 'ascii',
  minify: true,
  treeShaking: true,
  legalComments: 'none',
  tsconfigRaw: { compilerOptions: { jsx: 'react' } },
  define: { 'import.meta.env': '{}' },
  // The font file lists use Vite's import.meta.glob; none of them ends up in the engine (checked below).
  logOverride: { 'empty-import-meta': 'silent' },
  plugins: [withoutPackages, withoutModels],
  logLevel: 'warning'
});

// Only the files something was taken from: esbuild also reads the whole of what doc.ts imports, and a change there cannot
// change the engine.
const inputs = Object.entries(Object.values(result.metafile.outputs)[0].inputs)
  .filter(([path, { bytesInOutput }]) => bytesInOutput > 0 && !/^(none:|<)/.test(path))
  .map(([path]) => path)
  .map((path) => relative(repo, resolve(repo, path)))
  .sort();
if (inputs.some((path) => path.includes('node_modules'))) throw new Error('A package got into the engine.');
if (/import_meta|\.woff2/.test(result.outputFiles[0].text)) throw new Error('A font file list got into the engine.');
// The app ships this text as it is.
const names = [models, join(web, 'shared/imageModelLifecycle.ts')].flatMap((path) =>
  [...readFileSync(path, 'utf8').matchAll(/\bid: '([^']+)'/g)].map(([, name]) => name));
if (!names.length) throw new Error('The web’s image models have no names this script can read.');
const named = names.filter((name) => result.outputFiles[0].text.includes(name));
if (named.length) throw new Error(`The web's list of image models got into the engine: ${named.join(', ')}.`);

const banner =
  '// Made by apple/ComicStudio/scripts/build-lettering.mjs from the web’s lettering code. Do not edit: change the source and\n' +
  '// run it again. apple/ComicStudio/lettering/engine-manifest.json lists every file it was made from.\n';
const script = banner + result.outputFiles[0].text;
writeFileSync(engine, script);
writeFileSync(
  manifest,
  `${JSON.stringify(
    {
      note: 'Made by scripts/build-lettering.mjs. Do not edit.',
      esbuild: esbuild.version,
      engine: { [relative(repo, engine)]: sha(script) },
      inputs: Object.fromEntries(
        inputs.filter((path) => path !== relative(repo, models)).map((path) => [path, sha(readFileSync(join(repo, path)))])
      ),
      passages: { [relative(repo, models)]: passage }
    },
    null,
    2
  )}\n`
);
console.log(`${relative(repo, engine)}: ${Buffer.byteLength(script)} bytes from ${inputs.length} files (esbuild ${esbuild.version})`);
