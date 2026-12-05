// @vitest-environment node
/**
 * Crypto hygiene (docs/features/crypto-hygiene.md). Four checks over the backend, the shared code, the packages, the
 * Workers and the Pages functions, each with the uses that exist today written down here. A list only shrinks: a new
 * use fails, and so does one fewer until its entry is lowered or removed, so a clean-up stays clean.
 *
 *   1. TLS keeps Node's defaults. Nothing turns certificate checks off (`rejectUnauthorized` set to anything but
 *      `true`, `NODE_TLS_REJECT_UNAUTHORIZED`, a custom `checkServerIdentity`) or hand-picks curves, cipher lists,
 *      protocol versions or OpenSSL option bits (`ecdhCurve`, `ciphers`, `secureOptions`, `secureProtocol`,
 *      `minVersion` / `maxVersion`, `tls.DEFAULT_*`, set in an object or by assignment). The backend image's Node
 *      (22.20 or later, OpenSSL 3.5: tests/edge/nodeRuntime.test.ts) chooses them. The deploy config is read too
 *      (CONFIG_TLS_SETTINGS: the certificate-check and extra-CA variables, and the Node TLS and OpenSSL flags NODE_OPTIONS
 *      could carry): every string var in api-proxy/wrangler.jsonc reaches the backend container.
 *   2. No general-purpose crypto library is a dependency of any package.json (jose, jsonwebtoken, crypto-js,
 *      node-forge, tweetnacl, elliptic, @noble/*). `node:crypto` and WebCrypto cover what the code does.
 *   3. Node ciphers name their algorithm as a literal from CIPHER_MODES (AES-256-GCM, the only one used,
 *      server/src/lib/secureStore.ts), with an IV (`createCipheriv` / `createDecipheriv`, never the IV-less forms), no
 *      `-ecb` cipher name appears anywhere, and WebCrypto AES is AES-GCM (its names are read in any case, as WebCrypto
 *      reads them).
 *   4. `Math.random` is not used in server/src/services or server/src/routes, where ids, codes and tokens are made:
 *      those come from `node:crypto` (randomUUID, randomInt, randomBytes). RANDOM_BASELINE lists today's other uses
 *      (retry jitter), per file.
 *
 * Comment lines (starting with //, /* or *) are not read, so a note may name what it avoids.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..', '..');
const REPO_ROOT = join(ROOT, '..');
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.wrangler', '.git', '.turbo']);
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const TEST_FILE = /\.(test|spec)\.[a-z]+$/;

/** The backend, the shared code, the packages, every Worker, the Pages functions and the scripts that deploy them. */
const SERVER_SIDE_ROOTS = [
  'server',
  'shared',
  'packages',
  'api-proxy',
  'comics-edge',
  'data-egress',
  'email-worker',
  'live-worker',
  'artwork-backup',
  'functions',
  'deploy',
  'scripts'
];
/** The browser app, read for check 3 too (it encrypts with WebCrypto only). */
const CLIENT_ROOTS = ['App.tsx', 'index.tsx', 'components', 'contexts', 'hooks', 'lib', 'services', 'live'];

const posix = (p: string) => p.split(sep).join('/');
const rel = (abs: string) => posix(relative(ROOT, abs));

const walk = (path: string, keep: (file: string) => boolean): string[] => {
  let st;
  try {
    st = statSync(path);
  } catch {
    return [];
  }
  if (st.isFile()) return keep(path) ? [path] : [];
  return readdirSync(path)
    .filter((name) => !SKIP_DIRS.has(name) && !name.startsWith('.env'))
    .flatMap((name) => walk(join(path, name), keep));
};

const codeFiles = (roots: readonly string[], { tests = true } = {}) =>
  roots.flatMap((r) => walk(join(ROOT, r), (f) => CODE.test(f) && (tests || !TEST_FILE.test(f))));

export interface Hit {
  line: number;
  text: string;
}

/** Lines of code, with their numbers; a line that starts as a comment is left out. */
export const codeLines = (source: string): Hit[] =>
  source
    .split('\n')
    .map((text, i) => ({ line: i + 1, text }))
    .filter(({ text }) => !/^\s*(\/\/|\/\*|\*)/.test(text));

const hitsOf = (source: string, patterns: readonly RegExp[]): Hit[] =>
  codeLines(source).filter(({ text }) => patterns.some((p) => p.test(text)));

/** Per-file counts compared with a list that only shrinks; returns what does not match. */
const compareCounts = (actual: Record<string, Hit[]>, listed: Record<string, { count: number }>): string[] => {
  const problems: string[] = [];
  for (const [file, hits] of Object.entries(actual)) {
    const allowed = listed[file]?.count ?? 0;
    if (hits.length > allowed) {
      problems.push(`${file}: ${hits.length} use(s), ${allowed} listed: ${hits.map((h) => `${h.line}: ${h.text.trim()}`).join(' | ')}`);
    }
  }
  for (const [file, { count }] of Object.entries(listed)) {
    const found = actual[file]?.length ?? 0;
    if (found < count) problems.push(`${file}: ${found} use(s) now, ${count} listed; lower the entry so it stays that way`);
  }
  return problems;
};

const collect = (files: readonly string[], find: (source: string) => Hit[]): Record<string, Hit[]> => {
  const out: Record<string, Hit[]> = {};
  for (const file of files) {
    const hits = find(readFileSync(file, 'utf8'));
    if (hits.length) out[rel(file)] = hits;
  }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------------
// 1. TLS keeps Node's defaults

export const TLS_OPTIONS: readonly RegExp[] = [
  /\brejectUnauthorized\b(?!\s*:\s*true\b)/,
  /\bNODE_TLS_REJECT_UNAUTHORIZED\b/,
  /\bcheckServerIdentity\b/,
  /\becdhCurve\b/,
  /\bciphers\s*(?::|=(?!=))/,
  /\bsecureOptions\b/,
  /\bsecureProtocol\b/,
  /\b(?:min|max)Version\s*(?::|=(?!=))\s*['"`]TLS/,
  /\btls\.DEFAULT_[A-Z_]+\s*=(?!=)/
];

/** Files allowed to set one of TLS_OPTIONS, with how many lines and why. None today. Only shrinks. */
export const TLS_ALLOWLIST: Record<string, { count: number; reason: string }> = {};

export const tlsOverrides = (source: string): Hit[] => hitsOf(source, TLS_OPTIONS);

/**
 * What deploy and build config could hand the backend or a Worker to move TLS off Node's defaults: the environment
 * variable that turns certificate checks off, extra trusted CAs, and the Node flags (in NODE_OPTIONS or a command)
 * that pin protocol versions or ciphers, write session keys to a file, or load another OpenSSL config or its legacy
 * provider.
 */
export const CONFIG_TLS_SETTINGS: readonly RegExp[] = [
  /\bNODE_TLS_REJECT_UNAUTHORIZED\b/,
  /\bNODE_EXTRA_CA_CERTS\b/,
  /--tls-(?:(?:min|max)-v1\.\d|cipher-list|keylog)\b/,
  /--openssl-(?:legacy-provider|config|shared-config)\b/
];

export const configTlsSettings = (source: string): Hit[] => hitsOf(source, CONFIG_TLS_SETTINGS);

/** Deploy and build config that can set an environment variable for the backend or a Worker. */
const configFiles = (): string[] => [
  ...['Dockerfile', 'Dockerfile.cloudflare', 'railway.json', 'package.json'].map((f) => join(ROOT, f)),
  ...SERVER_SIDE_ROOTS.flatMap((r) => walk(join(ROOT, r), (f) => /(^|[\\/])(wrangler\.(jsonc?|toml)|package\.json)$/.test(f))),
  ...walk(join(REPO_ROOT, '.github', 'workflows'), (f) => /\.ya?ml$/.test(f))
];

// ---------------------------------------------------------------------------------------------------------------------
// 2. No general-purpose crypto library

export const CRYPTO_LIBRARIES: readonly string[] = ['jose', 'jsonwebtoken', 'crypto-js', 'node-forge', 'tweetnacl', 'elliptic'];
const CRYPTO_SCOPES: readonly string[] = ['@noble/'];

/** package.json (relative path) → the crypto libraries it already depends on. None today. Only shrinks. */
export const CRYPTO_LIBRARIES_PRESENT: Record<string, readonly string[]> = {};

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const;

const isCryptoLibrary = (name: string) => CRYPTO_LIBRARIES.includes(name) || CRYPTO_SCOPES.some((s) => name.startsWith(s));

/** The crypto libraries a package.json depends on, by name or through an `npm:` alias. */
export const cryptoLibrariesOf = (pkg: Record<string, unknown>): string[] => {
  const found = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    const deps = pkg[field];
    if (!deps || typeof deps !== 'object') continue;
    for (const [name, spec] of Object.entries(deps as Record<string, unknown>)) {
      if (isCryptoLibrary(name)) found.add(name);
      const alias = typeof spec === 'string' ? /^npm:((?:@[^/]+\/)?[^@]+)/.exec(spec)?.[1] : undefined;
      if (alias && isCryptoLibrary(alias)) found.add(alias);
    }
  }
  return [...found].sort();
};

const packageJsonFiles = () => walk(ROOT, (f) => /(^|[\\/])package\.json$/.test(f));

// ---------------------------------------------------------------------------------------------------------------------
// 3. Ciphers

/** The Node cipher algorithms in use (server/src/lib/secureStore.ts). Only shrinks. */
export const CIPHER_MODES: readonly string[] = ['aes-256-gcm'];
/** The WebCrypto AES algorithms in use (packages/monitor-core/src/sealed.ts, live-worker push). Only shrinks. */
export const WEBCRYPTO_AES: readonly string[] = ['AES-GCM'];

export const cipherProblems = (source: string): Hit[] => {
  const out: Hit[] = [];
  for (const { line, text } of codeLines(source)) {
    const problem = (why: string) => out.push({ line, text: `${why}: ${text.trim()}` });
    for (const m of text.matchAll(/\bcreate(?:Cipher|Decipher)(iv)?\s*\(\s*([^,)]*)/g)) {
      const arg = m[2].trim();
      const literal = /^(['"`])([^'"`]*)\1$/.exec(arg)?.[2];
      if (!m[1]) problem('cipher without an IV');
      else if (literal === undefined) problem('cipher algorithm is not a literal');
      else if (!CIPHER_MODES.includes(literal.toLowerCase())) problem(`cipher algorithm ${literal} is not listed`);
    }
    if (/['"`][^'"`\s]*-ecb\b[^'"`\s]*['"`]/i.test(text)) problem('ECB cipher name');
    // WebCrypto matches algorithm names in any case ('aes-cbc' is AES-CBC), so this does too.
    for (const m of text.matchAll(/['"`](aes-[a-z0-9]+)['"`]/gi)) {
      const name = m[1].toUpperCase();
      if (!WEBCRYPTO_AES.includes(name)) problem(`WebCrypto ${name} is not listed`);
    }
  }
  return out;
};

// ---------------------------------------------------------------------------------------------------------------------
// 4. Math.random where ids, codes and tokens are made

const RANDOM_ROOTS = ['server/src/services', 'server/src/routes'];

/** Today's Math.random uses in RANDOM_ROOTS, per file, with why each is not an id, code or token. Only shrinks. */
export const RANDOM_BASELINE: Record<string, { count: number; reason: string }> = {
  'server/src/services/modelBenchRunner.ts': { count: 1, reason: 'Up to 500 ms of jitter added to a retry wait; it names nothing.' }
};

export const mathRandomUses = (source: string): Hit[] => hitsOf(source, [/\bMath\.random\b/]);

// ---------------------------------------------------------------------------------------------------------------------

describe('the detectors', () => {
  it('finds a TLS option set away from its default, and leaves the default and comments alone', () => {
    const lines = (src: string) => tlsOverrides(src).map((h) => h.line);
    expect(lines('const agent = new Agent({ rejectUnauthorized: false });')).toEqual([1]);
    expect(lines("const o = { rejectUnauthorized: process.env.X !== '1' };")).toEqual([1]);
    expect(lines("process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';")).toEqual([1]);
    expect(lines("tls.connect({ host, ecdhCurve: 'P-256' });")).toEqual([1]);
    expect(lines("https.request({ ciphers: 'DEFAULT' });")).toEqual([1]);
    expect(lines('x({ secureOptions: 0 });\ny({ checkServerIdentity: () => undefined });')).toEqual([1, 2]);
    expect(lines("z({ minVersion: 'TLSv1' });\ntls.DEFAULT_MIN_VERSION = 'TLSv1';")).toEqual([1, 2]);
    expect(lines("opts.ciphers = 'RC4-SHA';\nopts.minVersion = 'TLSv1';\nopts.maxVersion=\"TLSv1.2\";")).toEqual([1, 2, 3]);
    expect(lines("const minVersion = 'TLSv1';\ntls.connect({ host, minVersion });")).toEqual([1]);
    expect(lines("if (opts.ciphers === undefined) use();\nconst minVersion = '1.4.0';")).toEqual([]);
    expect(lines('const agent = new Agent({ rejectUnauthorized: true });')).toEqual([]);
    expect(lines('// never set ecdhCurve or ciphers: here\n * NODE_TLS_REJECT_UNAUTHORIZED stays unset')).toEqual([]);
    expect(lines("if (tls.DEFAULT_MIN_VERSION === 'TLSv1.2') ok();")).toEqual([]);
  });

  it('finds TLS settings in deploy config: the environment variables and the Node flags', () => {
    const lines = (src: string) => configTlsSettings(src).map((h) => h.line);
    expect(lines('ENV NODE_OPTIONS="--tls-min-v1.0 --max-old-space-size=512"')).toEqual([1]);
    expect(lines('"NODE_OPTIONS": "--tls-cipher-list=RC4-SHA",\n"X": "--tls-max-v1.2"')).toEqual([1, 2]);
    expect(lines('ENV NODE_OPTIONS=--tls-keylog=/tmp/keys.log\nRUN node --openssl-legacy-provider build.js')).toEqual([1, 2]);
    expect(lines('NODE_EXTRA_CA_CERTS = "/etc/ca.pem"\nNODE_TLS_REJECT_UNAUTHORIZED: "0"\nnode --openssl-config=/x.cnf s.mjs')).toEqual([1, 2, 3]);
    expect(lines('ENV NODE_ENV=production \\\n    NODE_OPTIONS=--max-old-space-size=512')).toEqual([]);
  });

  it('finds a crypto library by name, by scope and through an alias', () => {
    expect(cryptoLibrariesOf({ dependencies: { jose: '^5.0.0', react: '^19.0.0' } })).toEqual(['jose']);
    expect(cryptoLibrariesOf({ devDependencies: { '@noble/curves': '^1.0.0' } })).toEqual(['@noble/curves']);
    expect(cryptoLibrariesOf({ dependencies: { jwt: 'npm:jsonwebtoken@9' } })).toEqual(['jsonwebtoken']);
    expect(cryptoLibrariesOf({ dependencies: { 'jose-helpers': '1.0.0', zod: '^3.0.0' } })).toEqual([]);
  });

  it('accepts AES-256-GCM with an IV and names every other cipher', () => {
    const why = (src: string) => cipherProblems(src).map((h) => h.text.split(':')[0]);
    expect(why("const c = crypto.createCipheriv('aes-256-gcm', key, iv);")).toEqual([]);
    expect(why("const d = crypto.createDecipheriv('aes-256-gcm', key, iv);")).toEqual([]);
    expect(why("crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, data);")).toEqual([]);
    expect(why("crypto.createCipheriv('aes-256-cbc', key, iv);")).toEqual(['cipher algorithm aes-256-cbc is not listed']);
    expect(why('crypto.createCipheriv(ALGORITHM, key, iv);')).toEqual(['cipher algorithm is not a literal']);
    expect(why("crypto.createCipher('aes-256-gcm', password);")).toEqual(['cipher without an IV']);
    expect(why("const mode = 'aes-128-ecb';")).toEqual(['ECB cipher name']);
    expect(why("crypto.subtle.importKey('raw', k, 'AES-CBC', false, ['encrypt']);")).toEqual(['WebCrypto AES-CBC is not listed']);
    expect(why("crypto.subtle.importKey('raw', k, 'aes-cbc', false, ['encrypt']);")).toEqual(['WebCrypto AES-CBC is not listed']);
    expect(why('crypto.subtle.encrypt({ name: "Aes-Ctr", counter, length: 64 }, key, data);')).toEqual(['WebCrypto AES-CTR is not listed']);
    expect(why("crypto.subtle.decrypt({ name: 'aes-gcm', iv }, key, data);")).toEqual([]);
  });

  it('counts Math.random in code, called or passed along, and not in comment lines', () => {
    expect(mathRandomUses('const id = Math.random().toString(36).slice(2);').length).toBe(1);
    expect(mathRandomUses('const delay = (r = Math.random) => r() * 100;').length).toBe(1);
    expect(mathRandomUses('// randomInt from node:crypto, not Math.random()\nconst n = randomInt(10);').length).toBe(0);
  });
});

describe('crypto hygiene', () => {
  it('TLS keeps its defaults in server code, Workers, functions and their deploy config', () => {
    const files = codeFiles(SERVER_SIDE_ROOTS);
    expect(files.length).toBeGreaterThan(300); // the walk really covered the backend and the Workers
    const problems = compareCounts(collect(files, tlsOverrides), TLS_ALLOWLIST);
    expect(problems).toEqual([]);

    const config = configFiles().filter((f) => {
      try {
        return statSync(f).isFile();
      } catch {
        return false;
      }
    });
    expect(config.map(rel)).toEqual(expect.arrayContaining(['Dockerfile.cloudflare', 'api-proxy/wrangler.jsonc']));
    const envProblems = config.flatMap((f) =>
      configTlsSettings(readFileSync(f, 'utf8')).map((h) => `${posix(relative(REPO_ROOT, f))}:${h.line}: ${h.text.trim()}`)
    );
    expect(envProblems).toEqual([]);
  });

  it('no package.json depends on a general-purpose crypto library beyond the listed ones', () => {
    const files = packageJsonFiles();
    expect(files.map(rel)).toEqual(expect.arrayContaining(['package.json', 'api-proxy/package.json', 'live-worker/package.json', 'packages/monitor-core/package.json']));
    const found: Record<string, string[]> = {};
    for (const file of files) {
      const libs = cryptoLibrariesOf(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>);
      if (libs.length) found[rel(file)] = libs;
    }
    expect(found).toEqual(CRYPTO_LIBRARIES_PRESENT);
  });

  it('Node ciphers are AES-256-GCM with an IV, nothing names ECB, and WebCrypto AES is AES-GCM', () => {
    const files = [...codeFiles(SERVER_SIDE_ROOTS), ...codeFiles(CLIENT_ROOTS)];
    const problems = Object.entries(collect(files, cipherProblems)).flatMap(([file, hits]) => hits.map((h) => `${file}:${h.line}: ${h.text}`));
    expect(problems).toEqual([]);
    // Every listed mode is still in use, so the lists stay exact.
    const all = files.map((f) => readFileSync(f, 'utf8')).join('\n');
    for (const mode of CIPHER_MODES) expect(all).toContain(`'${mode}'`);
    for (const name of WEBCRYPTO_AES) expect(all).toContain(`'${name}'`);
  });

  it('Math.random is not used in server services or routes beyond the listed jitter', () => {
    const files = codeFiles(RANDOM_ROOTS, { tests: false });
    expect(files.length).toBeGreaterThan(50);
    expect(compareCounts(collect(files, mathRandomUses), RANDOM_BASELINE)).toEqual([]);
  });
});
