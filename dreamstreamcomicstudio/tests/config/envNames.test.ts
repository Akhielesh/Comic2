// @vitest-environment node
/**
 * Every setting the server, the website and its build read has a row in docs/infrastructure/ENV_MATRIX.md, and every one
 * a person may set has a line in .env.example. The names are collected from the code, so a new setting without its line
 * fails here. The other way round, a name in either place that nothing reads any more fails too.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');

const sources = (dir: string): string[] =>
  fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const at = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === 'dist' ? [] : sources(at);
    return /\.(?:ts|tsx|mts)$/.test(entry.name) && !/\.test\.|testkit|\.d\.ts$/.test(entry.name) ? [at] : [];
  });

const NAME = '([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+|PORT)';
/** The ways the code asks for a setting: by name, through a small reader, or as the name kept beside a provider. */
const EVERYWHERE = [
  `(?:process\\.env|import\\.meta\\.env)\\??(?:\\.|\\[')${NAME}\\b`,
  `\\.(VITE_[A-Z0-9_]+)\\b`,
  `\\b\\w*(?:_ENV|_VAR|_FLAG)\\b = '${NAME}'`
];
const SERVER = [
  ...EVERYWHERE,
  `\\benv\\??(?:\\.|\\[')${NAME}\\b`,
  `\\b(?:envKey|hasEnv|providerTimeout|megabytes)\\('${NAME}'`,
  `\\b(?:keyEnv|baseUrlEnv|apiKeyEnv|envVar|fallbackEnvVar)\\??: '${NAME}'`
];

const collect = (files: string[], patterns: string[]): Set<string> => {
  const names = new Set<string>();
  const forms = patterns.map((p) => new RegExp(p, 'g'));
  for (const file of files) {
    const text = read(file);
    for (const form of forms) for (const m of text.matchAll(form)) names.add(m[1]);
    // A group of switches: `LIVE_FLAG_ENV = { queue: 'COMIC_LIVE_QUEUE', … }`.
    for (const group of text.matchAll(/\b[A-Z0-9_]+_ENV\b[^=;]*= \{([^}]*)\}/g)) {
      for (const m of group[1].matchAll(new RegExp(`: '${NAME}'`, 'g'))) names.add(m[1]);
    }
  }
  return names;
};

/** Put there by the host, the build or a test run. Nobody types them into an .env file. */
const SET_BY_THE_HOST = new Set([
  'NODE_ENV',
  'GIT_SHA',
  'BUILD_TIMESTAMP',
  'RAILWAY_GIT_COMMIT_SHA',
  'RAILWAY_DEPLOYMENT_TIMESTAMP',
  'VERCEL_GIT_COMMIT_SHA',
  'CF_PAGES_COMMIT_SHA',
  'CF_PAGES_COMMIT_TIMESTAMP',
  'LICENCE_MODULES_OUT',
  'QA_BUILD'
]);
/** Part of the build tool, not a setting. */
const NOT_A_SETTING = new Set(['BASE_URL']);

const server = collect([...sources('server/src'), ...sources('shared')], SERVER);
const site = collect([...['components', 'services', 'contexts', 'hooks', 'lib', 'live'].flatMap(sources), 'App.tsx', 'index.tsx', 'vite.config.ts'], EVERYWHERE);
// The name is put together from the effort (server/src/ai/reasoning.ts).
for (const effort of ['LOW', 'MEDIUM', 'HIGH']) server.add(`REASONING_BUDGET_${effort}`);
const names = [...new Set([...server, ...site])].filter((name) => !NOT_A_SETTING.has(name)).sort();

const matrix = read('docs/infrastructure/ENV_MATRIX.md');
const [current, retired] = matrix.split('### Retired');
const cellNames = (part: string): Set<string> =>
  new Set(
    part
      .split('\n')
      .filter((line) => line.startsWith('|') && !line.startsWith('| *(not an env var)*'))
      .flatMap((line) => [...line.split(/(?<!\\)\|/)[1].matchAll(new RegExp(NAME, 'g'))].map((m) => m[1]))
  );
const example = read('.env.example');
const exampleNames = new Set([...example.matchAll(/^#? ?([A-Z][A-Z0-9_]+)=/gm)].map((m) => m[1]));

describe('the settings the code reads', () => {
  it('finds them in the code', () => {
    expect(names.length).toBeGreaterThan(200);
    for (const name of ['LITEAPI_API_KEY', 'LIBRARY_LIMIT_MB', 'COMIC_WRITER_MODEL', 'COMIC_LIVE_QUEUE', 'OPENAI_REQUEST_TIMEOUT_MS', 'VITE_MAP_TILES_URL']) {
      expect(names, name).toContain(name);
    }
  });

  it('each have a row in the matrix', () => {
    const rows = cellNames(current);
    expect(names.filter((name) => !rows.has(name))).toEqual([]);
  });

  it('each have a line in .env.example, unless the host sets them', () => {
    expect(names.filter((name) => !exampleNames.has(name) && !SET_BY_THE_HOST.has(name))).toEqual([]);
  });

  it('leave no line behind that nothing reads', () => {
    const code = [
      ...['server/src', 'server/scripts', 'shared', 'components', 'services', 'contexts', 'hooks', 'lib', 'live', 'functions', 'api-proxy/src', 'live-worker/src', 'email-worker/src'].flatMap(sources),
      'App.tsx',
      'vite.config.ts',
      'artwork-backup/worker/index.mjs'
    ]
      .map(read)
      // A name that only a comment still mentions is not read by anything.
      .map((text) => text.replace(/^\s*(?:\/\/|\/?\*).*$/gm, ''));
    const used = (name: string): boolean => code.some((text) => new RegExp(`\\b${name}\\b`).test(text));
    expect([...exampleNames].filter((name) => !used(name) && !/^REASONING_BUDGET_/.test(name))).toEqual([]);
    expect([...cellNames(current)].filter((name) => !used(name) && !/^REASONING_BUDGET_/.test(name))).toEqual([]);
    // What the retired table names is really gone from the code.
    expect([...cellNames(retired.split('\n## ')[0])].filter((name) => names.includes(name))).toEqual([]);
  });
});
