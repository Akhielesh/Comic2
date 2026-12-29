#!/usr/bin/env node
// Packs the web's Latin lettering typefaces for the app, outlines and names untouched.
//
//   node apple/ComicStudio/scripts/build-letter-faces.mjs [folder with node_modules] [python3 with fonttools and brotli]
//
// Run it when the web's font files or the @fontsource versions change (scripts/check-lettering.py says when). It takes
// the WOFF2 files the web serves (the same slices, the same unicode ranges), unwraps each into the TrueType file inside,
// and writes what nobody edits by hand:
//   ComicStudio/Lettering/LetterFaces.zip       the TrueType files, compressed (an ordinary archive)
//   ComicStudio/Lettering/LetterFaces.json      which file holds which face and characters, and where in the archive
//   ComicStudio/Lettering/LetterCredits.json    who made them, and their licences, for the Acknowledgements page
//   lettering/faces-manifest.json               what they were made from, with its SHA-256

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..');
const repo = resolve(app, '../..');
const web = join(repo, 'dreamstreamcomicstudio');
const tools = resolve(process.argv[2] ?? web);
const python = process.argv[3] ?? 'python3';
const esbuild = createRequire(join(tools, 'package.json'))('esbuild');
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The lightest weight a lettering style can ask for (shared/comic/lettering/style.ts FONT_WEIGHTS). */
const LIGHTEST = 400;

// ── What the web serves ───────────────────────────────────────────────────────

const lists = [
  'components/comicstudio/lettering/fontFiles.ts',
  'components/comicstudio/lettering/fontTables/pro.ts',
  'shared/comic/lettering/fonts.ts'
];
const bundled = await esbuild.build({
  stdin: {
    contents:
      `export { FONT_FILES } from './${lists[0]}'; export { PRO_FONT_FILES } from './${lists[1]}';` +
      `export { FONT_REGISTRY, PRO_FONT_REGISTRY } from './${lists[2]}';`,
    resolveDir: web
  },
  bundle: true,
  write: false,
  format: 'esm',
  tsconfigRaw: {},
  define: { 'import.meta.glob': 'glob' },
  // Vite's import.meta.glob, for the one form the list uses: braces, and each file as its own path.
  banner: {
    js: `const braces = (p) => { const m = /\\{([^}]*)\\}/.exec(p); return m ? m[1].split(',').flatMap((o) => braces(p.replace(m[0], o))) : [p]; };
const glob = (patterns) => Object.fromEntries([patterns].flat().flatMap(braces).map((p) => [p, p.replace('/node_modules/', '')]));`
  },
  plugins: [
    {
      name: 'paths',
      setup(build) {
        build.onResolve({ filter: /\.woff2\?url$/ }, (args) => ({ path: args.path.replace('?url', ''), namespace: 'path' }));
        build.onLoad({ filter: /.*/, namespace: 'path' }, (args) => ({ contents: `export default ${JSON.stringify(args.path)}` }));
      }
    }
  ]
});
const { FONT_FILES, PRO_FONT_FILES, FONT_REGISTRY, PRO_FONT_REGISTRY } = await import(
  `data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`
);

const ranges = (css) =>
  css.split(',').map((part) => {
    const [from, to = from] = part.trim().replace(/^U\+/, '').split('-');
    return [parseInt(from, 16), parseInt(to, 16)];
  });

/** The named typefaces of a CSS stack, up to the first one that stands for the device's own. */
const named = (stack) => {
  const names = stack.split(',').map((name) => name.trim().replace(/^"|"$/g, ''));
  const own = names.findIndex((name) => ['system-ui', 'ui-monospace', '-apple-system', 'serif', 'sans-serif', 'monospace'].includes(name));
  return own < 0 ? names : names.slice(0, own);
};

const slices = {};
const fallbacks = {};
const files = [];
for (const [id, list] of [...Object.entries(FONT_FILES), ...Object.entries(PRO_FONT_FILES)]) {
  const { family, fallback } = FONT_REGISTRY[id] ?? PRO_FONT_REGISTRY[id];
  fallbacks[family] = named(fallback);
  for (const file of list) {
    if (file.weight < LIGHTEST) continue;
    if (!existsSync(join(tools, 'node_modules', file.url))) {
      // Vite lists only the files that are there, and so do we.
      if (list === FONT_FILES[id]) throw new Error(`Missing ${file.url}`);
      continue;
    }
    slices[file.subset] ??= ranges(file.unicodeRange);
    if (JSON.stringify(slices[file.subset]) !== JSON.stringify(ranges(file.unicodeRange))) throw new Error(`Two ranges for ${file.subset}`);
    files.push({ family, weight: file.weight, italic: file.style === 'italic', slice: file.subset, from: file.url });
  }
}

// ── Pack ──────────────────────────────────────────────────────────────────────

const out = join(app, 'ComicStudio/Lettering');
const archive = join(out, 'LetterFaces.zip');
const packed = JSON.parse(
  execFileSync(python, ['-I', join(here, 'pack-letter-faces.py'), join(tools, 'node_modules'), archive], {
    input: JSON.stringify(files.map((f) => f.from)),
    maxBuffer: 1 << 26
  })
);
const lines = (list) => list.map((item) => `  ${item}`).join(',\n');
writeFileSync(
  join(out, 'LetterFaces.json'),
  `{
 "note": "Made by scripts/build-letter-faces.mjs. Do not edit.",
 "slices": {
${lines(Object.entries(slices).map(([name, list]) => `${JSON.stringify(name)}: ${JSON.stringify(list)}`))}
 },
 "fallbacks": {
${lines(Object.entries(fallbacks).map(([family, names]) => `${JSON.stringify(family)}: ${JSON.stringify(names)}`))}
 },
 "faces": [
${lines(files.map(({ from, ...face }, i) => JSON.stringify({ ...face, ...packed.files[i] })))}
 ]
}
`
);

// ── Credits ───────────────────────────────────────────────────────────────────

/** One paragraph a line: the files break lines at eighty letters. */
const flowed = (text) =>
  text
    .replace(/\r/g, '')
    .replace(/^-{5,}$/gm, '')
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        // A short heading in capitals keeps its own line.
        .reduce((all, line) => (!all ? line : /^[^a-z]{1,40}$/.test(all) ? `${all}\n${line}` : `${all} ${line}`), '')
    )
    .filter(Boolean)
    .join('\n\n');

const packages = [...new Set(files.map((f) => f.from.split('/').slice(0, 2).join('/')))];
const versions = {};
const licences = {};
const typefaces = packages.map((name) => {
  const folder = join(tools, 'node_modules', name);
  const info = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  versions[name] = info.version;
  const at = files.findIndex((f) => f.from.startsWith(`${name}/`));
  const text = readFileSync(join(folder, 'LICENSE'), 'utf8');
  let copyright;
  if (info.license === 'OFL-1.1') {
    // The first line is every file's notice in a row; the licence itself starts at its title.
    copyright = text.split('\n', 1)[0].split(/ \S+\.ttf: /)[0].trim();
    licences['OFL-1.1'] ??= { id: 'OFL-1.1', name: 'SIL Open Font License 1.1', text: flowed(text.slice(text.indexOf('SIL OPEN FONT LICENSE'))) };
  } else if (info.license === 'Apache-2.0') {
    copyright = packed.files[at] && packed.copyrights[at];
    // One copy, without the appendix on how to apply it to one's own work.
    licences['Apache-2.0'] ??= { id: 'Apache-2.0', name: 'Apache License 2.0', text: flowed(text.slice(0, text.indexOf('APPENDIX:') > 0 ? text.indexOf('APPENDIX:') : undefined)) };
  }
  if (!copyright) throw new Error(`No licence or copyright for ${name}`);
  return { name: files[at].family.replace(/^DSL /, ''), copyright, licence: info.license };
});
writeFileSync(
  join(out, 'LetterCredits.json'),
  `${JSON.stringify({ note: 'Made by scripts/build-letter-faces.mjs. Do not edit.', typefaces, licences: Object.values(licences) }, null, 1)}\n`
);

// ── Manifest ──────────────────────────────────────────────────────────────────

const shas = (paths) => Object.fromEntries(paths.map((path) => [relative(repo, path), sha(readFileSync(path))]));
writeFileSync(
  join(app, 'lettering/faces-manifest.json'),
  `${JSON.stringify(
    {
      note: 'Made by scripts/build-letter-faces.mjs. Do not edit.',
      made: shas([archive, join(out, 'LetterFaces.json'), join(out, 'LetterCredits.json')]),
      inputs: shas(lists.map((path) => join(web, path))),
      packages: versions,
      files: Object.fromEntries(files.map((f) => [f.from, sha(readFileSync(join(tools, 'node_modules', f.from)))]))
    },
    null,
    2
  )}\n`
);
const size = readFileSync(archive).length;
console.log(`${files.length} files of ${typefaces.length} typefaces: ${size} bytes (${packed.files.reduce((n, f) => n + f.full, 0)} unpacked)`);
