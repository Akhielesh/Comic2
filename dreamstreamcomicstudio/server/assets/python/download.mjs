// Puts the compiled Python wheels scripts use most next to Pyodide, while the image is built. See README.md.
//
//   node download.mjs [--from=https://host/path/]   run where node_modules/pyodide is
//
// Every file is checked against the SHA-256 in Pyodide's own lock file. This never fails a build: a wheel that is not
// here is fetched by the sandbox when a script first needs it.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const WANTED = ['numpy', 'pandas', 'matplotlib', 'pillow', 'lxml', 'beautifulsoup4', 'html5lib', 'jinja2', 'charset-normalizer', 'python-calamine', 'xlrd', 'tzdata'];

const dir = path.dirname(createRequire(path.join(process.cwd(), 'package.json')).resolve('pyodide'));
const { version } = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8'));
const { packages } = JSON.parse(readFileSync(path.join(dir, 'pyodide-lock.json'), 'utf8'));
const from = process.argv.find((a) => a.startsWith('--from='))?.slice(7) ?? `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;

const names = new Set();
const add = (name) => {
  if (names.has(name) || !packages[name]) return;
  names.add(name);
  packages[name].depends.forEach(add);
};
WANTED.forEach(add);

const fetchOne = async ({ file_name: file, sha256 }) => {
  const target = path.join(dir, file);
  if (existsSync(target)) return 'here';
  for (let tries = 1; ; tries += 1) {
    try {
      const res = await fetch(new URL(file, from), { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const bytes = Buffer.from(await res.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('is not the file in the lock');
      writeFileSync(`${target}.part`, bytes);
      renameSync(`${target}.part`, target);
      return 'fetched';
    } catch (err) {
      if (tries === 3) return `${file} ${err.message}`;
    }
  }
};

const results = await Promise.all([...names].map((name) => fetchOne(packages[name])));
const missing = results.filter((r) => r !== 'here' && r !== 'fetched');
console.log(`Python packages: ${results.length - missing.length} of ${results.length} next to Pyodide ${version}.`);
for (const why of missing) console.warn(`  left for later: ${why}`);
