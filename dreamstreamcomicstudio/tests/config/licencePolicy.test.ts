// @vitest-environment node
/**
 * W1.6 licence gate (scripts/licence-check.mjs + scripts/licence-policy.json + licenceModules() in
 * vite.config.ts + scripts/notices.mjs). One policy over the npm lockfiles, the browser bundle,
 * platform-engine/engines.lock.json and the data assets:
 *   - browser: MIT / Apache / BSD / ISC / MPL / OFL, plus the notice-only BlueOak-1.0.0 and Zlib (lead decision L1);
 *   - GPL and LGPL: server-only, and only from the allowlist (libvips through sharp, poppler, ffmpeg);
 *   - blocked everywhere: AGPL, SSPL, BUSL, PolyForm, CC-NC, source-available, no licence;
 *   - a named denylist; jszip under its MIT option; Liberation fonts 2.x (OFL) only;
 *   - the libraries a bundled package's own dist file carries (BUNDLED_LIBRARIES: docx's 45, jszip's 4) are recorded,
 *     judged under the browser rules, and held to the installed files (an unrecorded one fails);
 *   - known violations are owner decisions (KNOWN), never silent and never a dependency change.
 * Fixtures are synthetic lockfiles / engine locks / asset records judged by the REAL policy rules
 * (FIXTURE_POLICY leaves out only the repository's own data-asset records).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type Plugin, type Rollup } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import * as gate from '../../scripts/licence-check.mjs';
import { BUNDLED_NOTICES, bundledNotices, engineNotices, engineNoticesFromDisk, webNotices } from '../../scripts/notices.mjs';
import viteConfig, { licenceModules } from '../../vite.config';

const APP = fileURLToPath(new URL('../..', import.meta.url));
const REPO = path.resolve(APP, '..');
const POLICY = gate.loadPolicy(path.join(APP, 'scripts/licence-policy.json'));
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** The real rules without the repository's own data-asset records (some of which are KNOWN owner
 *  decisions); 'the real repository' and the notices tests judge those records. */
const FIXTURE_POLICY = (() => {
  const p = clone(POLICY);
  p.dataAssets.records = [];
  return p;
})();

type Pkg = { version?: string; license?: string; dev?: boolean; name?: string };
const lockfile = (pkgs: Record<string, Pkg>) => ({
  lockfileVersion: 3,
  packages: {
    '': { name: 'fixture' },
    ...Object.fromEntries(Object.entries(pkgs).map(([key, v]) => [`node_modules/${key}`, { version: '1.0.0', ...v }])),
  },
});
const bundle = (...pkgs: { name: string; version?: string; licence: string | null }[]) => ({
  version: 1,
  packages: pkgs.map((p) => ({ key: `node_modules/${p.name}`, name: p.name, version: p.version ?? '1.0.0', licence: p.licence, modules: 1 })),
  vendored: [] as string[],
  firstPartyModules: 1,
});

type GateOpts = Parameters<typeof gate.runGate>[0];
/** The gate over fixtures only: nothing is read from the repository except the real policy. */
const fixtureGate = (opts: GateOpts = {}) =>
  gate.runGate({
    root: '/nonexistent/licence-fixture',
    policy: FIXTURE_POLICY,
    lockfiles: {},
    engines: {},
    dataAssetFiles: [],
    vendoredDirs: [],
    htmlPages: [],
    exists: () => true,
    ...opts,
  });
const failuresOf = (g: ReturnType<typeof gate.runGate>, name: string) => g.failures.filter((r) => r.name === name);
const kinds = (g: ReturnType<typeof gate.runGate>, name: string) => failuresOf(g, name).flatMap((r) => r.problems.map((p) => p.kind));

describe('npm lockfiles', () => {
  it('a clean fixture lockfile passes (control)', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({
      a: { license: 'MIT' }, b: { license: 'Apache-2.0' }, c: { license: '(MIT OR Apache-2.0)' }, d: { license: 'BSD-3-Clause' }, e: { license: 'ISC', dev: true },
    }) } });
    expect(g.failures).toEqual([]);
    expect(g.ok).toBe(true);
  });

  it.each([
    'AGPL-3.0-only', 'AGPL-3.0-or-later', 'SSPL-1.0', 'BUSL-1.1', 'PolyForm-Noncommercial-1.0.0', 'PolyForm-Shield-1.0.0',
    'CC-BY-NC-4.0', 'CC-BY-NC-SA-4.0', 'Elastic-2.0', 'UNLICENSED',
  ])('a fixture lockfile with %s fails, in production and dev dependencies alike', (licence) => {
    for (const dev of [false, true]) {
      const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({ ok: { license: 'MIT' }, bad: { license: licence, dev } }) } });
      expect(g.ok).toBe(false);
      expect(kinds(g, 'bad')).toEqual(['blocked']);
      expect(failuresOf(g, 'ok')).toEqual([]);
    }
  });

  it('a fixture lockfile with no licence, or a non-SPDX one nobody has read, fails', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({ none: {}, blank: { license: ' ' }, custom: { license: 'SEE LICENSE IN LICENSE.txt' } }) } });
    expect(kinds(g, 'none')).toEqual(['no-licence']);
    expect(kinds(g, 'blank')).toEqual(['no-licence']);
    expect(kinds(g, 'custom')).toEqual(['unrecognised']);
  });

  it('judges SPDX expressions: OR passes on an allowed option, AND needs every part', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({
      either: { license: '(AGPL-3.0-only OR MIT)' },
      both: { license: '(MIT AND SSPL-1.0)' },
      nested: { license: '(MIT AND (BSD-2-Clause OR GPL-3.0-only))' },
    }) } });
    expect(failuresOf(g, 'either')).toEqual([]);
    expect(kinds(g, 'both')).toEqual(['blocked']);
    expect(failuresOf(g, 'nested')).toEqual([]);
    expect(g.results.find((r) => r.name === 'either')?.effective).toBe('MIT');
  });

  it('GPL/LGPL on the server only from the allowlist (libvips through sharp passes, anything else fails)', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({
      '@img/sharp-libvips-linux-x64': { license: 'LGPL-3.0-or-later' },
      '@img/sharp-win32-x64': { license: 'Apache-2.0 AND LGPL-3.0-or-later' },
      'some-gpl-tool': { license: 'GPL-3.0-only', dev: true },
      'gpl-with-exception': { license: 'GPL-2.0-only WITH Classpath-exception-2.0' },
    }) } });
    expect(failuresOf(g, '@img/sharp-libvips-linux-x64')).toEqual([]);
    expect(failuresOf(g, '@img/sharp-win32-x64')).toEqual([]);
    expect(kinds(g, 'some-gpl-tool')).toEqual(['copyleft-not-allowlisted']);
    expect(kinds(g, 'gpl-with-exception')).toEqual(['copyleft-not-allowlisted']);
  });

  it('an npm alias cannot borrow a name on the GPL/LGPL server allowlist (aliases count for the denylist only)', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({
      '@img/sharp-libvips-linux-x64': { license: 'GPL-3.0-only', name: 'some-gpl-lib' },
      '@img/sharp-libvips-linux-arm64': { license: 'LGPL-3.0-or-later' },
    }) } });
    expect(kinds(g, 'some-gpl-lib')).toEqual(['copyleft-not-allowlisted']);
    expect(failuresOf(g, '@img/sharp-libvips-linux-arm64')).toEqual([]);
  });

  it('compares SPDX ids case-insensitively', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({ lower: { license: 'mit' }, agpl: { license: 'agpl-3.0-only' } }) } });
    expect(failuresOf(g, 'lower')).toEqual([]);
    expect(kinds(g, 'agpl')).toEqual(['blocked']);
  });

  it('finds and checks a lockfile the policy does not name (a new Worker, the engine image)', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'licence-root-'));
    try {
      mkdirSync(path.join(root, 'new-worker'), { recursive: true });
      mkdirSync(path.join(root, 'tests/fixtures'), { recursive: true });
      writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify(lockfile({ ok: { license: 'MIT' } })));
      writeFileSync(path.join(root, 'new-worker/package-lock.json'), JSON.stringify(lockfile({ sneaky: { license: 'SSPL-1.0', dev: true } })));
      // Synthetic test fixtures are never shipped and are not read.
      writeFileSync(path.join(root, 'tests/fixtures/package-lock.json'), JSON.stringify(lockfile({ fixture: { license: 'AGPL-3.0-only' } })));
      expect(gate.scanLockfiles(root, POLICY)).toEqual(['new-worker/package-lock.json', 'package-lock.json']);
      const policy = clone(FIXTURE_POLICY);
      policy.dataAssets.records = [];
      policy.vendored.records = [];
      const g = gate.runGate({ root, policy, engines: {}, htmlPages: [] });
      expect(g.failures.map((r) => [r.name, r.source])).toEqual([['sneaky', 'new-worker/package-lock.json: node_modules/sneaky']]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reads every Worker lockfile the policy names', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({}), 'api-proxy/package-lock.json': lockfile({ evil: { license: 'BUSL-1.1', dev: true } }) } });
    expect(kinds(g, 'evil')).toEqual(['blocked']);
    expect(failuresOf(g, 'evil')[0].source).toMatch(/^api-proxy\/package-lock\.json: /);
    for (const f of POLICY.lockfiles as string[]) expect(f).toMatch(/package-lock\.json$/);
    expect(POLICY.lockfiles).toEqual(expect.arrayContaining(['package-lock.json', 'api-proxy/package-lock.json', 'comics-edge/package-lock.json', 'live-worker/package-lock.json', 'email-worker/package-lock.json']));
  });
});

describe('SPDX WITH exceptions are judged, never assumed to add rights', () => {
  const COMMONS = ['Apache-2.0 WITH Commons-Clause', 'MIT WITH Commons-Clause', '(Apache-2.0 WITH Commons-Clause)', 'apache-2.0 with commons-clause'];
  /** One package `p` under `licence`, judged in one scope: browser (in the bundle report), server or dev. */
  const inScope = (scope: 'browser' | 'server' | 'dev', licence: string) => {
    const g = fixtureGate({
      lockfiles: { 'package-lock.json': lockfile({ p: { license: licence, dev: scope === 'dev' } }) },
      browserModules: scope === 'browser' ? bundle({ name: 'p', licence }) : null,
    });
    const r = g.results.find((x) => x.name === 'p');
    expect(r?.scope).toBe(scope);
    return g;
  };

  it.each(['browser', 'server', 'dev'] as const)('Commons Clause written as WITH fails as blocked in %s scope', (scope) => {
    for (const licence of COMMONS) {
      const g = inScope(scope, licence);
      expect(kinds(g, 'p')).toEqual(['blocked']);
      expect(g.ok).toBe(false);
    }
  });

  it.each(['browser', 'server', 'dev'] as const)('Apache-2.0 WITH LLVM-exception still passes in %s scope', (scope) => {
    const g = inScope(scope, 'Apache-2.0 WITH LLVM-exception');
    expect(g.failures).toEqual([]);
    expect(g.results.find((r) => r.name === 'p')?.effective).toBe('Apache-2.0 WITH LLVM-exception');
  });

  it('an exception the policy does not list fails, and an OR alternative without one still rescues the package', () => {
    expect(kinds(inScope('server', 'MIT WITH Some-Restriction-1.0'), 'p')).toEqual(['exception-not-allowed']);
    const either = inScope('browser', '(Apache-2.0 WITH Commons-Clause OR MIT)');
    expect(either.failures).toEqual([]);
    expect(either.results.find((r) => r.name === 'p')?.effective).toBe('MIT');
    // An exception is judged on top of its base licence, never instead of it.
    expect(kinds(inScope('server', 'AGPL-3.0-only WITH LLVM-exception'), 'p')).toEqual(['blocked']);
    for (const id of POLICY.withExceptions.allow as string[]) expect(gate.parseSpdx(`Apache-2.0 WITH ${id}`)).not.toBeNull();
  });
});

describe('browser bundle (the licenceModules() report)', () => {
  it.each(['GPL-3.0-only', 'GPL-2.0-or-later', 'LGPL-2.1-or-later', 'LGPL-3.0-only'])('a %s module in the browser list fails', (licence) => {
    const lock = lockfile({ copyleft: { license: licence } });
    const asServer = fixtureGate({ lockfiles: { 'package-lock.json': lock } });
    expect(kinds(asServer, 'copyleft')).toEqual(['copyleft-not-allowlisted']);
    const inBrowser = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle({ name: 'copyleft', licence }) });
    expect(kinds(inBrowser, 'copyleft')).toEqual(['copyleft-in-browser']);
    expect(failuresOf(inBrowser, 'copyleft')[0].scope).toBe('browser');
  });

  it('the server copyleft allowlist never reaches the browser', () => {
    const lock = lockfile({ '@img/sharp-libvips-linux-x64': { license: 'LGPL-3.0-or-later' } });
    expect(fixtureGate({ lockfiles: { 'package-lock.json': lock } }).ok).toBe(true);
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle({ name: '@img/sharp-libvips-linux-x64', licence: 'LGPL-3.0-or-later' }) });
    expect(kinds(g, '@img/sharp-libvips-linux-x64')).toEqual(['copyleft-in-browser']);
  });

  it('BlueOak-1.0.0 and Zlib are notice-only licences allowed in the browser (sax in docx, pako in jszip)', () => {
    const lock = lockfile({ sax: { license: 'BlueOak-1.0.0' }, pako: { license: '(MIT AND Zlib)' }, zlibonly: { license: 'Zlib' } });
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle({ name: 'sax', licence: 'BlueOak-1.0.0' }, { name: 'pako', licence: '(MIT AND Zlib)' }, { name: 'zlibonly', licence: 'Zlib' }) });
    expect(g.failures).toEqual([]);
    expect(g.results.filter((r) => r.scope === 'browser').map((r) => [r.name, r.status])).toEqual([['sax', 'ok'], ['pako', 'ok'], ['zlibonly', 'ok']]);
    expect(FIXTURE_POLICY.scopes.browser.$comment).toMatch(/BlueOak-1\.0\.0 and Zlib: both are permissive, notice-only licences \(OSI-approved\)/);
  });

  it('the other server-only permissive licences (CC0, Unlicense, W3C) pass on the server and still fail in the browser', () => {
    const lock = lockfile({ cc0: { license: 'CC0-1.0' }, unl: { license: 'Unlicense' }, w3c: { license: 'W3C-20150513' } });
    expect(fixtureGate({ lockfiles: { 'package-lock.json': lock } }).ok).toBe(true);
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle({ name: 'cc0', licence: 'CC0-1.0' }, { name: 'unl', licence: 'Unlicense' }, { name: 'w3c', licence: 'W3C-20150513' }) });
    for (const n of ['cc0', 'unl', 'w3c']) expect(kinds(g, n)).toEqual(['not-allowed']);
  });

  it('an unknown licence still fails, in the browser and on the server, and so does a near-miss of an allowed id', () => {
    const lock = lockfile({ odd: { license: 'LicenseRef-Mystery-1.0' }, blue2: { license: 'BlueOak-2.0.0' }, zlibish: { license: 'Zlib-acknowledgement' } });
    const server = fixtureGate({ lockfiles: { 'package-lock.json': lock } });
    for (const n of ['odd', 'blue2', 'zlibish']) expect(kinds(server, n)).toEqual(['not-allowed']);
    const browser = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle({ name: 'odd', licence: 'LicenseRef-Mystery-1.0' }, { name: 'blue2', licence: 'BlueOak-2.0.0' }, { name: 'zlibish', licence: 'Zlib-acknowledgement' }) });
    for (const n of ['odd', 'blue2', 'zlibish']) {
      expect(kinds(browser, n)).toEqual(['not-allowed']);
      expect(failuresOf(browser, n)[0].scope).toBe('browser');
    }
    // A Zlib part does not rescue an unknown one: AND needs every part.
    const both = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({ mix: { license: '(Zlib AND LicenseRef-Mystery-1.0)' } }) }, browserModules: bundle({ name: 'mix', licence: '(Zlib AND LicenseRef-Mystery-1.0)' }) });
    expect(kinds(both, 'mix')).toEqual(['not-allowed']);
  });

  it('the browser families pass: MIT, Apache, BSD, ISC, MPL, OFL', () => {
    const ids = ['MIT', 'MIT-0', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'ISC', 'MPL-2.0', 'OFL-1.1'];
    const lock = lockfile(Object.fromEntries(ids.map((id) => [`p-${id}`, { license: id }])));
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: bundle(...ids.map((id) => ({ name: `p-${id}`, licence: id }))) });
    expect(g.failures).toEqual([]);
    expect(g.results.filter((r) => r.scope === 'browser' && r.source.startsWith('node_modules/'))).toHaveLength(ids.length);
  });

  it('a bundled package the lockfile does not list is judged from the report', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({}) }, browserModules: bundle({ name: 'stray', licence: 'GPL-3.0-only' }) });
    expect(kinds(g, 'stray')).toEqual(['copyleft-in-browser']);
  });

  it('CI mode refuses to pass without the bundle report, and checks the built notices name every bundled package', () => {
    expect(fixtureGate({ requireBrowserModules: true }).failures.map((r) => r.problems[0].kind)).toEqual(['no-browser-report']);
    const lock = lockfile({ a: { license: 'MIT' }, b: { license: 'ISC' } });
    const report = bundle({ name: 'a', licence: 'MIT' }, { name: 'b', licence: 'ISC' });
    const heading = `DreamStream — ${gate.WEB_NOTICES_TITLE}\n`;
    expect(fixtureGate({ requireBrowserModules: true, lockfiles: { 'package-lock.json': lock }, browserModules: report, noticesText: `${heading}a@1.0.0 — MIT\nb@1.0.0 — ISC` }).ok).toBe(true);
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: report, noticesText: `${heading}a@1.0.0 — MIT` });
    expect(g.failures.flatMap((r) => r.problems.map((p) => p.message))).toEqual(['b@1.0.0 is bundled but not in the notices']);
  });

  it('CI mode fails on an empty or malformed bundle report and on notices that are not the web app\'s', () => {
    const lock = lockfile({ a: { license: 'MIT' } });
    const good = bundle({ name: 'a', licence: 'MIT' });
    const notices = `DreamStream — ${gate.WEB_NOTICES_TITLE}\na@1.0.0 — MIT`;
    const ci = (browserModules: unknown, noticesText = notices) =>
      fixtureGate({ requireBrowserModules: true, lockfiles: { 'package-lock.json': lock }, browserModules, noticesText });
    expect(ci(good).ok).toBe(true);
    // What a Vite/Rollup upgrade that broke the hooks would produce, with an empty notices file.
    const empty = ci({ version: 1, packages: [], vendored: [], firstPartyModules: 0 }, '');
    expect(empty.ok).toBe(false);
    expect(empty.failures.flatMap((r) => r.problems.map((p) => p.kind)).sort()).toEqual(['no-browser-report', 'notices-not-web']);
    for (const broken of [
      { ...good, packages: [] },
      { ...good, firstPartyModules: 0 },
      { ...good, version: 2 },
      { ...good, packages: 'node_modules/a' },
    ]) expect(ci(broken).failures.flatMap((r) => r.problems.map((p) => p.kind))).toEqual(['no-browser-report']);
    // A report with packages but notices from somewhere else (or none at all) fails too.
    expect(ci(good, 'a@1.0.0 — MIT').failures.flatMap((r) => r.problems.map((p) => p.kind))).toEqual(['notices-not-web']);
    // Outside CI an unusable report is a warning, not a failure.
    const local = fixtureGate({ lockfiles: { 'package-lock.json': lock }, browserModules: { version: 1, packages: [], vendored: [], firstPartyModules: 0 } });
    expect(local.ok).toBe(true);
    expect(local.warnings.join('\n')).toMatch(/browser bundle report is not usable/);
  });

  it('maps module ids to packages (nested, scoped, queries, assets) and finds vendored first-party code', () => {
    const root = '/app';
    const versions: Record<string, unknown> = {
      '/app/node_modules/jszip': { name: 'jszip', version: '3.10.1', license: '(MIT OR GPL-3.0-or-later)' },
      '/app/node_modules/@scope/pkg': { name: '@scope/pkg', version: '2.0.0', license: 'MIT' },
      '/app/node_modules/a/node_modules/b': { name: 'b', version: '0.1.0', licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] },
    };
    const report = gate.browserModulesReport([
      '/app/node_modules/jszip/dist/jszip.min.js',
      '/app/node_modules/jszip/lib/index.js',
      '/app/node_modules/@scope/pkg/files/font.woff2?url',
      'node_modules/a/node_modules/b/index.js',
      '\0vite/preload-helper.js',
      '/app/components/x.tsx',
      '/app/packages/platform-render/src/vendor/pptxgenjs/pptxgen.es.js',
    ], { root, readPackageJson: (dir) => versions[dir] ?? null });
    expect(report.packages).toEqual([
      { key: 'node_modules/@scope/pkg', name: '@scope/pkg', version: '2.0.0', licence: 'MIT', modules: 1 },
      { key: 'node_modules/a/node_modules/b', name: 'b', version: '0.1.0', licence: '(MIT OR Apache-2.0)', modules: 1 },
      { key: 'node_modules/jszip', name: 'jszip', version: '3.10.1', licence: '(MIT OR GPL-3.0-or-later)', modules: 2 },
    ]);
    expect(report.vendored).toEqual(['packages/platform-render/src/vendor/pptxgenjs']);
    expect(report.firstPartyModules).toBe(2);
  });
});

describe('the named denylist', () => {
  const DENIED = [
    '@tiptap-pro/extension-comments', '@univerjs-pro/sheets-pivot', '@blocknote/xl-ai', '@docx-editor.dev/pro', '@docx-editor.dev/editor-api',
    '@docx-editor.dev/docx-to-pdf', '@docx-editor.dev/telemetry', 'superdoc', 'pdf-lib', 'presenton',
  ];
  it.each(DENIED)('%s fails whatever its licence and scope, and no exception rescues it', (name) => {
    const policy = clone(FIXTURE_POLICY);
    policy.exceptions.push({ package: name, licence: 'MIT', decision: 'owner', reason: 'fixture' });
    for (const dev of [false, true]) {
      const g = fixtureGate({ policy, lockfiles: { 'package-lock.json': lockfile({ [name]: { license: 'MIT', dev } }) } });
      expect(kinds(g, name)).toEqual(['denied']);
      expect(g.known).toEqual([]);
    }
  });

  it('the maintained fork @cantoo/pdf-lib passes, and an npm alias cannot hide a denied package', () => {
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({
      '@cantoo/pdf-lib': { license: 'MIT' },
      'my-editor': { license: 'MIT', name: '@tiptap-pro/extension-ai' },
    }) } });
    expect(failuresOf(g, '@cantoo/pdf-lib')).toEqual([]);
    expect(kinds(g, '@tiptap-pro/extension-ai')).toEqual(['denied']);
  });
});

describe('platform-engine/engines.lock.json', () => {
  const sha = (c: string) => c.repeat(64);
  const engine = (over: Record<string, unknown> = {}) => ({
    id: 'qpdf', version: '12.4.2', asset: 'qpdf-12.4.2-bin-linux-x86_64.zip', sha256: sha('a'), licence: 'Apache-2.0',
    source: 'https://github.com/qpdf/qpdf/releases/tag/v12.4.2', trust: 'untrusted-ok', pool: 'light', build: 'upstream', ...over,
  });
  const engineGate = (engines: unknown[]) => fixtureGate({ engines: { 'platform-engine/engines.lock.json': { version: 1, engines } } });

  it('a well-formed lock with permissive engines and allowlisted poppler passes', () => {
    const g = engineGate([engine(), engine({ id: 'poppler-utils', version: '24.02.0', asset: 'poppler.tar.xz', sha256: sha('b'), licence: 'GPL-2.0-or-later', pool: 'heavy', trust: 'own' })]);
    expect(g.failures).toEqual([]);
    expect(g.results.filter((r) => r.scope === 'engine').map((r) => r.name)).toEqual(['engine:qpdf', 'engine:poppler-utils']);
  });

  it.each([
    ['AGPL-3.0-only', 'blocked'],
    ['GPL-3.0-only', 'copyleft-not-allowlisted'],
    ['LicenseRef-Proprietary', 'not-allowed'],
    ['SSPL-1.0', 'blocked'],
  ])('a fixture engine with %s fails (%s)', (licence, kind) => {
    const g = engineGate([engine({ id: 'ghostscript', licence })]);
    expect(kinds(g, 'engine:ghostscript')).toEqual([kind]);
  });

  it.each([
    ['no sha256', { sha256: undefined }],
    ['a short sha256', { sha256: 'abc123' }],
    ['an uppercase sha256', { sha256: sha('A') }],
    ['an http source', { source: 'http://example.com/x.zip' }],
    ['no source', { source: undefined }],
    ['an unknown pool', { pool: 'gpu' }],
    ['an unknown field', { downloadUrl: 'https://x' }],
  ])('an engine entry with %s fails the schema', (_label, over) => {
    const e = engine(over);
    for (const k of Object.keys(e)) if ((e as Record<string, unknown>)[k] === undefined) delete (e as Record<string, unknown>)[k];
    const g = engineGate([e]);
    expect(g.ok).toBe(false);
    expect(g.failures.flatMap((r) => r.problems.map((p) => p.kind))).toContain('schema');
  });

  it('the sha256 and https-source rules hold even if the policy schema is loosened', () => {
    const policy = clone(FIXTURE_POLICY);
    const props = policy.engines.schema.properties.engines.items.properties;
    props.sha256 = { type: 'string' };
    props.source = { type: 'string' };
    const loose = (over: Record<string, unknown>) => fixtureGate({ policy, engines: { 'platform-engine/engines.lock.json': { version: 1, engines: [engine(over)] } } });
    expect(loose({}).failures).toEqual([]);
    expect(loose({ sha256: 'deadbeef' }).failures.flatMap((r) => r.problems.map((p) => p.message))).toEqual(['sha256 must be 64 lowercase hex characters']);
    expect(loose({ source: 'http://mirror.example/x' }).failures.flatMap((r) => r.problems.map((p) => p.message))).toEqual(['source must be an https:// URL']);
  });

  it('the named denylist covers engines: an engine presenton fails as denied, and no exception rescues it', () => {
    const policy = clone(FIXTURE_POLICY);
    policy.exceptions.push({ package: 'engine:presenton', licence: 'Apache-2.0', decision: 'owner', reason: 'fixture' });
    const g = fixtureGate({ policy, engines: { 'platform-engine/engines.lock.json': { version: 1, engines: [engine({ id: 'presenton', licence: 'Apache-2.0' })] } } });
    expect(kinds(g, 'engine:presenton')).toEqual(['denied']);
    expect(g.known).toEqual([]);
    // The bare id never reaches the copyleft allowlist: only engine:<id> may name it.
    expect(kinds(engineGate([engine({ id: 'superdoc', licence: 'MIT' })]), 'engine:superdoc')).toEqual(['denied']);
  });

  it('the Liberation 2.x pin holds for engines too (Debian fonts-liberation is the 1.x GPL build)', () => {
    expect(kinds(engineGate([engine({ id: 'liberation-fonts', version: '1.07.4', licence: 'OFL-1.1' })]), 'engine:liberation-fonts')).toEqual(['asset-version']);
    expect(kinds(engineGate([engine({ id: 'fonts-liberation', version: '1.07.4-11', licence: 'GPL-2.0-only WITH Font-exception-2.0' })]), 'engine:fonts-liberation').sort())
      .toEqual(['asset-version', 'copyleft-not-allowlisted']);
    expect(engineGate([engine({ id: 'fonts-liberation2', version: '2.1.5', licence: 'OFL-1.1' })]).failures).toEqual([]);
  });

  it('a duplicate id or a wrong lock version fails', () => {
    expect(engineGate([engine(), engine()]).failures.flatMap((r) => r.problems.map((p) => p.message))).toContain('duplicate engine id qpdf');
    const g = fixtureGate({ engines: { 'platform-engine/engines.lock.json': { version: 2, engines: [engine()] } } });
    expect(g.failures.flatMap((r) => r.problems.map((p) => p.message))).toContain('$.version: must be 1');
  });

  it('the engine notices list every engine with its licence, source and sha256', () => {
    const text = engineNotices({ version: 1, engines: [engine()] }, { root: APP, policy: POLICY });
    expect(text).toContain('qpdf@12.4.2 — Apache-2.0 — https://github.com/qpdf/qpdf/releases/tag/v12.4.2');
    expect(text).toContain(`sha256 ${sha('a')}; upstream build`);
  });

  it('notices.mjs --engines also lists the image\'s npm runtime (platform-engine/package-lock.json) with each package\'s own licence text', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'licence-engine-notices-'));
    try {
      const put = (rel: string, text: string) => { mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); writeFileSync(path.join(root, rel), text); };
      put('platform-engine/engines.lock.json', JSON.stringify({ version: 1, engines: [engine()] }));
      put('platform-engine/package-lock.json', JSON.stringify(lockfile({
        sharp: { version: '0.34.4', license: 'Apache-2.0' },
        '@img/sharp-libvips-linux-x64': { version: '1.2.3', license: 'LGPL-3.0-or-later' },
        jszip: { version: '3.10.1', license: '(MIT OR GPL-3.0-or-later)' },
        vitest: { version: '3.2.4', license: 'MIT', dev: true },
      })));
      put('platform-engine/node_modules/sharp/LICENSE', 'Apache License fixture text for sharp');
      put('platform-engine/node_modules/@img/sharp-libvips-linux-x64/LICENSE', 'GNU LESSER GENERAL PUBLIC LICENSE fixture text for libvips');
      const text = engineNoticesFromDisk({ root, policy: POLICY });
      expect(text).toContain('qpdf@12.4.2 — Apache-2.0');
      expect(text).toMatch(/^npm packages in the engine image \(3\)$/m);
      expect(text).toContain('sharp@0.34.4 — Apache-2.0');
      expect(text).toContain('@img/sharp-libvips-linux-x64@1.2.3 — LGPL-3.0-or-later');
      expect(text).toMatch(/==== @img\/sharp-libvips-linux-x64@1\.2\.3 ====\n\nGNU LESSER GENERAL PUBLIC LICENSE fixture text for libvips/);
      expect(text).toContain('jszip@3.10.1 — MIT');
      expect(text).not.toContain('vitest');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('data assets (fonts, ICC profiles)', () => {
  const withRecords = (records: unknown[], extra: Record<string, unknown> = {}) => {
    const policy = clone(FIXTURE_POLICY);
    policy.dataAssets.records = records;
    Object.assign(policy.dataAssets, extra);
    return policy;
  };
  const font = (over: Record<string, unknown> = {}) => ({
    name: 'Fixture Sans', files: ['assets/fonts/FixtureSans-*.ttf'], licence: 'OFL-1.1', scope: 'server',
    terms: 'OFL-1.1: embed and redistribute, never sold alone', licenceFile: 'assets/fonts/OFL.txt', ...over,
  });

  it('a font with a complete record passes (control)', () => {
    const g = fixtureGate({ policy: withRecords([font()]), dataAssetFiles: ['assets/fonts/FixtureSans-Bold.ttf'] });
    expect(g.failures).toEqual([]);
  });

  it('a data asset with no recorded terms fails: no record at all, or a record without terms', () => {
    const none = fixtureGate({ policy: withRecords([]), dataAssetFiles: ['platform-engine/assets/icc/GRACoL2013_CRPC6.icc'] });
    expect(kinds(none, 'platform-engine/assets/icc/GRACoL2013_CRPC6.icc')).toEqual(['asset-unrecorded']);
    const noTerms = fixtureGate({ policy: withRecords([font({ terms: '' })]), dataAssetFiles: ['assets/fonts/FixtureSans-Bold.ttf'] });
    expect(kinds(noTerms, 'asset:Fixture Sans')).toEqual(['asset-no-terms']);
  });

  it('a record whose licence text is missing, or two records for one file, fail', () => {
    const missing = fixtureGate({ policy: withRecords([font()]), dataAssetFiles: ['assets/fonts/FixtureSans-Bold.ttf'], exists: (rel) => !rel.endsWith('OFL.txt') });
    expect(kinds(missing, 'asset:Fixture Sans')).toEqual(['asset-no-licence-file']);
    const twice = fixtureGate({ policy: withRecords([font(), font({ name: 'Other' })]), dataAssetFiles: ['assets/fonts/FixtureSans-Bold.ttf'] });
    expect(kinds(twice, 'assets/fonts/FixtureSans-Bold.ttf')).toEqual(['asset-ambiguous']);
  });

  it('a Liberation 1.x entry fails and 2.x passes', () => {
    const lib = (version: string, licence: string) => font({ name: 'Liberation Sans', version, licence, files: ['assets/fonts/LiberationSans-*.ttf'], terms: 'fonts for the print engine' });
    const files = ['assets/fonts/LiberationSans-Regular.ttf'];
    const v1 = fixtureGate({ policy: withRecords([lib('1.07.4', 'GPL-2.0-with-font-exception')]), dataAssetFiles: files });
    expect(kinds(v1, 'asset:Liberation Sans').sort()).toEqual(['asset-version', 'copyleft-not-allowlisted']);
    const v1Mislabelled = fixtureGate({ policy: withRecords([lib('1.07.4', 'OFL-1.1')]), dataAssetFiles: files });
    expect(kinds(v1Mislabelled, 'asset:Liberation Sans')).toEqual(['asset-version']);
    const v2 = fixtureGate({ policy: withRecords([lib('2.1.5', 'OFL-1.1')]), dataAssetFiles: files });
    expect(v2.failures).toEqual([]);
    const unversioned = fixtureGate({ policy: withRecords([font({ name: 'Liberation Serif', files: ['assets/fonts/LiberationSans-*.ttf'] })]), dataAssetFiles: files });
    expect(kinds(unversioned, 'asset:Liberation Serif')).toEqual(['asset-version']);
  });

  it('model files are data assets too: ONNX, TFLite, MediaPipe .task and RTen files need a record', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'licence-models-'));
    try {
      const files = ['public/models/a/m.onnx', 'public/models/b/m.tflite', 'public/models/c/m.task', 'platform-engine/models/ocr.rten', 'node_modules/x/m.onnx'];
      for (const f of files) { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), 'x'); }
      const found = gate.scanDataAssets(root, POLICY);
      expect(found).toEqual(['platform-engine/models/ocr.rten', 'public/models/a/m.onnx', 'public/models/b/m.tflite', 'public/models/c/m.task']);
      const g = fixtureGate({ policy: withRecords([]), dataAssetFiles: found });
      for (const f of found) expect(kinds(g, f)).toEqual(['asset-unrecorded']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('a browser-served font follows the browser rules', () => {
    const g = fixtureGate({ policy: withRecords([font({ scope: 'browser', licence: 'CC0-1.0' })]), dataAssetFiles: ['assets/fonts/FixtureSans-Bold.ttf'] });
    expect(kinds(g, 'asset:Fixture Sans')).toEqual(['not-allowed']);
  });

  it('an ICC profile with custom terms passes only once the terms are verified', () => {
    const icc = { name: 'GRACoL2013_CRPC6', files: ['platform-engine/assets/icc/*.icc'], licence: 'LicenseRef-GRACoL-ICC', scope: 'engine',
      terms: 'may be embedded in output files; not altered or sold', licenceFile: 'platform-engine/assets/icc/LICENSE.txt' };
    const files = ['platform-engine/assets/icc/GRACoL2013_CRPC6.icc'];
    const unlisted = fixtureGate({ policy: withRecords([icc]), dataAssetFiles: files });
    expect(kinds(unlisted, 'asset:GRACoL2013_CRPC6')).toEqual(['not-allowed']);
    const custom = (verified: boolean) => ({ customLicences: { 'LicenseRef-GRACoL-ICC': { terms: icc.terms, scopes: ['engine'], verified } } });
    const unverified = fixtureGate({ policy: withRecords([icc], custom(false)), dataAssetFiles: files });
    expect(kinds(unverified, 'asset:GRACoL2013_CRPC6')).toEqual(['asset-terms-unverified', 'not-allowed']);
    expect(fixtureGate({ policy: withRecords([icc], custom(true)), dataAssetFiles: files }).failures).toEqual([]);
    const wrongScope = fixtureGate({ policy: withRecords([{ ...icc, scope: 'browser' }], custom(true)), dataAssetFiles: files });
    expect(kinds(wrongScope, 'asset:GRACoL2013_CRPC6')).toEqual(['asset-scope', 'not-allowed']);
  });
});

describe('vendored code and CDN scripts', () => {
  it('vendored code needs a record, its LICENSE and a PATCHES.md', () => {
    const dir = 'packages/platform-render/src/vendor/pptxgenjs';
    expect(fixtureGate({ vendoredDirs: [dir] }).failures).toEqual([]);
    const noFiles = fixtureGate({ vendoredDirs: [dir], exists: () => false });
    expect(kinds(noFiles, 'pptxgenjs').sort()).toEqual(['vendored-no-licence', 'vendored-no-patches']);
    const unknown = fixtureGate({ vendoredDirs: ['lib/vendor/mystery'] });
    expect(kinds(unknown, 'lib/vendor/mystery')).toEqual(['vendored-unrecorded']);
  });

  it('finds vendored code anywhere, public/ included (it ships to browsers as is)', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'licence-vendor-'));
    try {
      for (const d of ['public/vendor/widget', 'packages/x/src/vendor/lib', 'node_modules/y/vendor/z', 'dist/vendor/built']) mkdirSync(path.join(root, d), { recursive: true });
      expect(gate.scanVendored(root, POLICY)).toEqual(['packages/x/src/vendor/lib', 'public/vendor/widget']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('a CDN script in index.html needs a record with a browser licence', () => {
    const html = (src: string) => [{ file: 'index.html', html: `<script defer src="${src}" integrity="sha512-x"></script>` }];
    expect(fixtureGate({ htmlPages: html('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js') }).failures).toEqual([]);
    const g = fixtureGate({ htmlPages: html('https://cdn.example.com/agpl-widget.js') });
    expect(g.failures.map((r) => r.problems[0].kind)).toEqual(['script-unrecorded']);
  });
});

describe('owner decisions and elections', () => {
  it('a recorded owner decision turns a violation into KNOWN with its reason; a changed licence or version fails again', () => {
    const policy = clone(FIXTURE_POLICY);
    policy.exceptions = [{ package: 'odd', version: '1.0.0', licence: 'Elastic-2.0', decision: 'owner', status: 'pending', reason: 'dormant tool, owner deciding' }];
    const known = fixtureGate({ policy, lockfiles: { 'package-lock.json': lockfile({ odd: { license: 'Elastic-2.0' } }) } });
    expect(known.ok).toBe(true);
    expect(known.known.map((r) => [r.name, r.status, r.decision])).toEqual([['odd', 'known', 'owner decision (pending): dormant tool, owner deciding']]);
    expect(gate.formatGate(known)).toMatch(/^KNOWN {2}odd@1\.0\.0 \[server\] Elastic-2\.0/m);
    expect(fixtureGate({ policy, lockfiles: { 'package-lock.json': lockfile({ odd: { license: 'SSPL-1.0' } }) } }).ok).toBe(false);
    expect(fixtureGate({ policy, lockfiles: { 'package-lock.json': lockfile({ odd: { license: 'Elastic-2.0', version: '1.0.1' } }) } }).ok).toBe(false);
  });

  it('every real owner decision names the package, version, licence, where it is used and the options', () => {
    expect(POLICY.exceptions.length).toBeGreaterThan(0);
    for (const e of POLICY.exceptions) {
      expect(e.package).toBeTruthy();
      expect(e.version).toMatch(/^\d+(\.\d+)*$/);
      expect(e.licence).toBeTruthy();
      expect(e.decision).toBe('owner');
      expect(e.reason).toMatch(/components\/|chunk|used|Pulled in/);
      expect(e.reason).toMatch(/Owner options/);
    }
  });

  it('jszip is recorded under its MIT option, and an election that is not an option fails', () => {
    const eff = gate.effectiveLicence({ name: 'jszip', version: '3.10.1', licence: '(MIT OR GPL-3.0-or-later)' }, POLICY);
    expect(eff.licence).toBe('MIT');
    expect(eff.note).toMatch(/elected MIT/);
    const g = fixtureGate({ lockfiles: { 'package-lock.json': lockfile({ jszip: { license: '(MIT OR GPL-3.0-or-later)' } }) }, browserModules: bundle({ name: 'jszip', licence: '(MIT OR GPL-3.0-or-later)' }) });
    expect(g.failures).toEqual([]);
    expect(g.results.find((r) => r.name === 'jszip')?.effective).toBe('MIT');
    const policy = clone(FIXTURE_POLICY);
    policy.elections.jszip.licence = 'Apache-2.0';
    const bad = fixtureGate({ policy, lockfiles: { 'package-lock.json': lockfile({ jszip: { license: '(MIT OR GPL-3.0-or-later)' } }) } });
    expect(kinds(bad, 'jszip')).toEqual(['election-mismatch']);
  });

  it('a non-SPDX licence string is mapped only by a clarification for that exact version', () => {
    const lock = (version: string) => ({ 'package-lock.json': lockfile({ duck: { license: 'BSD', version } }) });
    expect(fixtureGate({ lockfiles: lock('0.1.12') }).failures).toEqual([]);
    // 'BSD' is not an SPDX id on any allowlist: a new version must be read again before it passes.
    expect(kinds(fixtureGate({ lockfiles: lock('0.1.13') }), 'duck')).toEqual(['not-allowed']);
  });
});

describe('notices', () => {
  it('THIRD-PARTY-NOTICES.txt lists each bundled package with the licence we rely on and its own licence text', () => {
    const text = webNotices({ packages: [
      { key: 'node_modules/jszip', name: 'jszip', version: '3.10.1', licence: '(MIT OR GPL-3.0-or-later)' },
      { key: 'node_modules/clsx', name: 'clsx', version: '2.1.1', licence: 'MIT' },
    ], vendored: [] }, { root: APP, policy: POLICY });
    expect(text).toContain('jszip@3.10.1 — MIT');
    expect(text).toMatch(/elected MIT from '\(MIT OR GPL-3\.0-or-later\)'/);
    expect(text).toContain('clsx@2.1.1 — MIT');
    expect(text).toMatch(/==== .*clsx@2\.1\.1.* ====\n\nMIT License/);
    // Browser fonts and CDN scripts are named too.
    expect(text).toContain('IBM Plex Sans — OFL-1.1');
    expect(text).toContain('jspdf@2.5.1 — MIT — https://cdnjs.cloudflare.com/');
    // The browser-shipped models, with their label attribution.
    expect(text).toContain('YAMNet sound model@1 — Apache-2.0 AND CC-BY-4.0 — https://huggingface.co/audiomagic/yamnet-onnx');
    expect(text).toContain('AudioSet ontology by Google, licensed under CC BY 4.0');
    expect(text).toContain('MediaPipe object detector (EfficientDet-Lite0 int8)@1 — Apache-2.0 AND CC-BY-4.0');
    expect(text).toContain('COCO dataset labels by the COCO Consortium, licensed under CC BY 4.0');
    expect(text).toContain('MediaPipe pose landmarker (lite)@1 — Apache-2.0');
    expect(text.startsWith(`DreamStream — ${gate.WEB_NOTICES_TITLE}\n`)).toBe(true);
    // Deterministic.
    expect(webNotices({ packages: [{ key: 'node_modules/clsx', name: 'clsx', version: '2.1.1', licence: 'MIT' }] }, { root: APP, policy: POLICY }))
      .toBe(webNotices({ packages: [{ key: 'node_modules/clsx', name: 'clsx', version: '2.1.1', licence: 'MIT' }] }, { root: APP, policy: POLICY }));
  });
});

describe('credits for data and for the Python packages', () => {
  const text = webNotices({ packages: [] }, { root: APP, policy: POLICY });
  const read = (file: string) => readFileSync(path.join(APP, file), 'utf8');

  it('names every table the server carries, with the licence its own first lines give', () => {
    const tables = readdirSync(path.join(APP, 'server/src/data')).filter((file) => file.endsWith('.ts') && !file.includes('.test.'));
    expect(tables.length).toBeGreaterThan(3);
    for (const file of tables) {
      const record = POLICY.credits.data.find((r: { table?: string }) => r.table === `server/src/data/${file}`);
      expect(record, file).toBeTruthy();
      expect(text).toContain(`${record.name} — ${record.licence} — ${record.source}`);
      const said = read(record.table).split('\n', 4).join(' ').match(/CC BY(?:-SA)? 4\.0|public domain/i)?.[0];
      expect(record.licence.replace(/^CC-(BY(?:-SA)?)-4\.0$/, 'CC $1 4.0').toLowerCase(), file).toBe(said?.toLowerCase());
    }
  });

  it('names the outside sources whose terms ask for a credit, in the words the cards use', () => {
    const line = (name: string) => text.split('\n').find((l) => l.startsWith(`${name} — `));
    expect(line('OpenStreetMap')).toMatch(/ — ODbL-1\.0 — https:\/\/www\.openstreetmap\.org\/copyright$/);
    expect(line('Wikipedia and Wikivoyage')).toMatch(/ — CC-BY-SA-4\.0 — /);
    expect(read('server/src/lib/travel/wikivoyage.ts')).toContain("WIKIVOYAGE_CREDIT = 'Wikivoyage, CC BY-SA 4.0'");
  });

  it('names every Python package the backend carries, as its folder lists them', () => {
    const rows = [...read('server/assets/python/README.md').matchAll(/^\| (\S+\.whl) \| (\S+) \| (\S+) \|/gm)].map((m) => ({ file: m[1], name: m[2], licence: m[3] }));
    expect(rows.map((r) => r.file).sort()).toEqual(readdirSync(path.join(APP, 'server/assets/python')).filter((f) => f.endsWith('.whl')).sort());
    for (const row of rows) expect(text).toContain(`${row.name}@${row.file.split('-')[1]} — ${row.licence}`);
  });
});

/** The licence-text blocks of a notices file: who each one is printed for, and its text. */
const noticeBlocks = (text: string) => {
  const body = text.slice(text.indexOf('\nLicence texts\n'));
  const parts = body.split(/^==== (.+) ====$/m);
  const blocks: { who: string[]; text: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) blocks.push({ who: parts[i].split(', '), text: parts[i + 1].trim() });
  return blocks;
};
const blockWith = (text: string, needle: string) => noticeBlocks(text).filter((b) => b.text.includes(needle));
const installed = (rel: string) => existsSync(path.join(APP, rel));

describe('notices for code bundled inside a package (docx carries sax and pako, jszip carries pako)', () => {
  const docxAndJszip = { packages: [
    { key: 'node_modules/docx', name: 'docx', version: '9.11.0', licence: 'MIT' },
    { key: 'node_modules/jszip', name: 'jszip', version: '3.10.1', licence: '(MIT OR GPL-3.0-or-later)' },
  ], vendored: [] };

  it('the docx entry prints sax\'s BlueOak-1.0.0 notice with sax\'s copyright line, pako\'s MIT text and the zlib licence', () => {
    const text = webNotices(docxAndJszip, { root: APP, policy: POLICY });
    expect(text).toMatch(/^docx@9\.11\.0 — MIT\n {4}Bundles sax \(BlueOak-1\.0\.0\) and pako \(MIT AND Zlib\); their notices are printed with this package's\.$/m);
    expect(text).toMatch(/^jszip@3\.10\.1 — MIT\n {4}elected MIT from .*; Bundles pako \(MIT AND Zlib\)/m);

    const sax = blockWith(text, 'sax — BlueOak-1.0.0');
    expect(sax).toHaveLength(1);
    expect(sax[0].who).toEqual(['docx@9.11.0']);
    expect(sax[0].text).toMatch(/^sax — BlueOak-1\.0\.0\nCopyright \(c\) Isaac Z\. Schlueter and Contributors\n\n# Blue Oak Model License\n\nVersion 1\.0\.0\n/);
    expect(sax[0].text).toContain('also gets the text of this license or a link to\n<https://blueoakcouncil.org/license/1.0.0>.');

    const mit = blockWith(text, 'pako — MIT');
    expect(mit).toHaveLength(1);
    expect(mit[0].who).toEqual(['docx@9.11.0', 'jszip@3.10.1']);
    expect(mit[0].text).toContain('Copyright (C) 2014-2017 by Vitaly Puzrin and Andrei Tuputcyn');
    expect(mit[0].text).toContain('Permission is hereby granted, free of charge');

    const zlib = blockWith(text, "pako's zlib port — Zlib");
    expect(zlib).toHaveLength(1);
    expect(zlib[0].who).toEqual(['docx@9.11.0', 'jszip@3.10.1']);
    expect(zlib[0].text).toContain('(C) 1995-2013 Jean-loup Gailly and Mark Adler');
    expect(zlib[0].text).toContain("This software is provided 'as-is', without any express or implied");
    expect(zlib[0].text).toMatch(/3\. This notice may not be removed or altered from any source distribution\.$/);
    // A package that bundles nothing gets no extra note or text.
    expect(webNotices({ packages: [{ key: 'node_modules/clsx', name: 'clsx', version: '2.1.1', licence: 'MIT' }] }, { root: APP, policy: POLICY })).not.toMatch(/Bundles |sax — |pako/);
  });

  it('without the installed libraries the pinned texts are printed, and they equal what the installed sax and pako ship', () => {
    const empty = mkdtempSync(path.join(os.tmpdir(), 'notices-pinned-'));
    try {
      const pinned = webNotices(docxAndJszip, { root: empty, policy: POLICY });
      for (const needle of ['sax — BlueOak-1.0.0\nCopyright (c) Isaac Z. Schlueter and Contributors\n\n# Blue Oak Model License', 'Andrei Tuputcyn', 'Jean-loup Gailly and Mark Adler']) {
        expect(blockWith(pinned, needle).map((b) => b.who[0])).toEqual(['docx@9.11.0']);
      }
      const fromPins = bundledNotices('docx', 'node_modules/docx', empty);
      expect(fromPins?.texts.map((t) => t.file)).toEqual(['sax/LICENSE.md', 'pako/LICENSE', 'pako/lib/zlib/deflate.js']);
      // Where the libraries are installed (nested under docx, or hoisted), the texts come from them and match the pins.
      const saxHere = installed('node_modules/docx/node_modules/sax/LICENSE.md') || installed('node_modules/sax/LICENSE.md');
      const pakoHere = installed('node_modules/docx/node_modules/pako/LICENSE') || installed('node_modules/pako/LICENSE');
      if (saxHere && pakoHere) expect(bundledNotices('docx', 'node_modules/docx', APP)).toEqual(fromPins);
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
    expect(bundledNotices('clsx', 'node_modules/clsx', APP)).toBeNull();
    expect(bundledNotices('constructor', 'node_modules/constructor', APP)).toBeNull();
  });

  it('each printed notice\'s evidence marker is still in the installed dist file (a bump that drops sax or pako is noticed)', () => {
    const facts: Record<string, { file: string; marker: string }[]> = {};
    for (const [outer, parts] of Object.entries(BUNDLED_NOTICES)) facts[outer] = parts.map((p) => p.evidence);
    expect(Object.keys(facts).sort()).toEqual(['docx', 'jszip']);
    for (const [outer, evidence] of Object.entries(facts)) {
      for (const e of evidence) {
        const file = path.join(APP, 'node_modules', outer, e.file);
        if (!existsSync(file)) continue; // not installed in this checkout: CI's npm ci installs it
        expect(readFileSync(file, 'utf8'), `${outer}/${e.file} carries ${e.marker}`).toContain(e.marker);
      }
    }
    // jszip's browser build (what Vite resolves through its "browser" field) carries pako's zlib port too.
    const jszipDist = path.join(APP, 'node_modules/jszip/dist/jszip.min.js');
    if (existsSync(jszipDist)) {
      const js = readFileSync(jszipDist, 'utf8');
      expect(JSON.parse(readFileSync(path.join(APP, 'node_modules/jszip/package.json'), 'utf8')).browser['./lib/index']).toBe('./dist/jszip.min.js');
      for (const m of ['JSZip uses the library pako', 'invalid distance too far back', 'incorrect header check']) expect(js).toContain(m);
    }
  });

  it('every library whose notice is printed is a recorded bundled library of that package, under the same licence', () => {
    const spdx = (s: string) => gate.spdxToString(gate.parseSpdx(s));
    /** The libraries `outer` carries, through nested records (docx carries jszip's dist file, so pako too). */
    const carried = (outer: string, seen = new Set<string>()): Record<string, string> => {
      const rec = gate.BUNDLED_LIBRARIES[outer];
      if (!rec || seen.has(outer)) return {};
      seen.add(outer);
      let out: Record<string, string> = { ...rec.libraries };
      for (const lib of Object.keys(rec.libraries)) out = { ...carried(lib, seen), ...out };
      return out;
    };
    for (const [outer, parts] of Object.entries(BUNDLED_NOTICES)) {
      const libs = carried(outer);
      for (const p of parts) expect(libs[p.name] && spdx(libs[p.name]), `${outer} → ${p.name}`).toBe(spdx(p.licence));
    }
    expect(Object.keys(carried('docx'))).toHaveLength(49);
  });
});

describe('libraries bundled inside a package\'s own dist file (BUNDLED_LIBRARIES)', () => {
  /** Where the installed copy of a bundled library is: nested under the outer package first, then hoisted. */
  const installedPackageJson = (outer: string, lib: string): string | null => {
    for (const dir of [`node_modules/${outer}/node_modules/${lib}`, `node_modules/${lib}`]) if (installed(`${dir}/package.json`)) return path.join(APP, dir, 'package.json');
    return null;
  };
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'licence-bundled-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const writePackage = (root: string, name: string, files: Record<string, string>) => {
    for (const [rel, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(root, 'node_modules', name, rel)), { recursive: true });
      writeFileSync(path.join(root, 'node_modules', name, rel), text);
    }
  };

  it('the installed docx and jszip dist files carry exactly the recorded libraries: one added or dropped by a bump fails', () => {
    expect(Object.keys(gate.BUNDLED_LIBRARIES).sort()).toEqual(['@aiden0z/pptx-renderer', 'docx', 'jszip']);
    let checked = 0;
    // docx's own nested jszip is held to jszip's record too: its dist file is the one docx's region carries.
    const copies: [string, string][] = [['docx', 'node_modules/docx'], ['jszip', 'node_modules/jszip'], ['jszip', 'node_modules/docx/node_modules/jszip'], ['@aiden0z/pptx-renderer', 'node_modules/@aiden0z/pptx-renderer']];
    for (const [name, key] of copies) {
      const rec = gate.BUNDLED_LIBRARIES[name];
      const onDisk = gate.bundledLibrariesOnDisk(rec, APP, key);
      if (onDisk === null) continue; // not installed in this checkout: CI's npm ci installs it
      checked++;
      const recorded = Object.keys(rec.libraries).sort();
      expect({ key, unrecorded: onDisk.filter((n) => !recorded.includes(n)), gone: recorded.filter((n) => !onDisk.includes(n)) }).toEqual({ key, unrecorded: [], gone: [] });
    }
    if (installed('node_modules/docx/dist/index.mjs')) {
      const regions = gate.regionLibraries(readFileSync(path.join(APP, 'node_modules/docx/dist/index.mjs'), 'utf8'));
      expect(regions).toHaveLength(45);
      // The libraries the L1 decision is about, and the nested ones (readable-stream lives under stream-browserify).
      expect(regions).toEqual(expect.arrayContaining(['sax', 'jszip', 'hash.js', 'xml-js', 'nanoid', 'buffer', 'readable-stream', 'stream-browserify']));
      expect(regions.some((n) => /rolldown|oxc/.test(n))).toBe(false);
      expect(checked).toBeGreaterThanOrEqual(2);
    }
  });

  it('every recorded licence is the one the installed copy declares, and passes the browser rules', () => {
    let compared = 0;
    for (const [outer, rec] of Object.entries(gate.BUNDLED_LIBRARIES)) {
      for (const [lib, licence] of Object.entries(rec.libraries)) {
        const pj = installedPackageJson(outer, lib);
        if (pj) {
          compared++;
          expect(gate.licenceOfPackageJson(JSON.parse(readFileSync(pj, 'utf8'))), `${outer} → ${lib} (${pj})`).toBe(licence);
        }
        const r = gate.evaluateItem({ name: lib, licence, scope: 'browser', source: `${outer} → ${lib}` }, POLICY);
        expect([lib, r.status, r.problems]).toEqual([lib, 'ok', []]);
      }
    }
    if (installed('node_modules/docx/node_modules/sax/package.json')) expect(compared).toBeGreaterThanOrEqual(30);
    // The L1 allowlist entries are exercised by real records, not only by fixtures.
    const used = new Set(Object.values(gate.BUNDLED_LIBRARIES).flatMap((rec) => Object.values(rec.libraries)).flatMap((l) => l.match(/[A-Za-z0-9.-]+/g) ?? []));
    for (const id of ['BlueOak-1.0.0', 'Zlib', 'MIT', 'ISC', 'BSD-3-Clause']) expect(used.has(id), id).toBe(true);
  });

  it('the gate judges every library a bundled package carries under the browser rules (nested records included)', () => {
    const report = bundle({ name: 'docx', version: '9.11.0', licence: 'MIT' }, { name: 'jszip', version: '3.10.1', licence: '(MIT OR GPL-3.0-or-later)' });
    const g = fixtureGate({ browserModules: report });
    expect(g.failures).toEqual([]);
    const bundled = g.results.filter((r) => / \(bundled in /.test(r.subject));
    expect(bundled.filter((r) => r.subject.endsWith('(bundled in docx@9.11.0)'))).toHaveLength(49);
    expect(bundled.filter((r) => r.subject.endsWith('(bundled in jszip@3.10.1)')).map((r) => r.name).sort()).toEqual(['immediate', 'lie', 'pako', 'setimmediate']);
    expect(bundled.every((r) => r.scope === 'browser' && r.status === 'ok')).toBe(true);
    expect(bundled.find((r) => r.subject === 'sax (bundled in docx@9.11.0)')).toMatchObject({ effective: 'BlueOak-1.0.0', source: 'node_modules/docx/dist/index.mjs: sax' });
    expect(bundled.find((r) => r.subject === 'pako (bundled in docx@9.11.0)')?.source).toBe('node_modules/docx/dist/index.mjs → jszip/dist/jszip.min.js: pako');
    // The fixture root has no node_modules: the gate says it judged from the records alone.
    expect(g.warnings.filter((w) => /could not be read/.test(w))).toHaveLength(2);
    expect(g.info).toContain('browser bundle: 53 checks of the libraries carried inside bundled packages\' own dist files');

    // The L1 entries are what lets sax and pako through: without them the bundled copies fail like any other module.
    const strict = clone(FIXTURE_POLICY);
    strict.scopes.browser.allow = strict.scopes.browser.allow.filter((id: string) => id !== 'BlueOak-1.0.0' && id !== 'Zlib');
    const s = gate.runGate({ root: '/nonexistent/licence-fixture', policy: strict, lockfiles: {}, engines: {}, dataAssetFiles: [], vendoredDirs: [], htmlPages: [], exists: () => true, browserModules: report });
    expect(s.failures.map((r) => r.subject).sort()).toEqual(['pako (bundled in docx@9.11.0)', 'pako (bundled in jszip@3.10.1)', 'sax (bundled in docx@9.11.0)']);

    // A copyleft or unknown library inside a bundled package fails the gate, and a package with no record adds nothing.
    const records = { widget: { file: 'dist/index.mjs', format: 'regions' as const, libraries: { gplish: 'GPL-3.0-only', odd: 'LicenseRef-Mystery-1.0', fine: 'MIT' } } };
    const w = fixtureGate({ browserModules: bundle({ name: 'widget', licence: 'MIT' }, { name: 'docx', version: '9.11.0', licence: 'MIT' }), bundledLibraries: records });
    expect(kinds(w, 'gplish')).toEqual(['copyleft-in-browser']);
    expect(kinds(w, 'odd')).toEqual(['not-allowed']);
    expect(w.results.filter((r) => / \(bundled in docx/.test(r.subject))).toEqual([]);
  });

  it('a library the installed dist file carries but the records do not name fails; one the file no longer carries warns', () => {
    const root = path.join(tmp, 'regions');
    writePackage(root, 'widget', {
      'package.json': JSON.stringify({ name: 'widget', version: '1.0.0', license: 'MIT' }),
      'dist/index.mjs': [
        '//#region \\0rolldown/runtime.js', 'var a = 1;', '//#endregion',
        '//#region \\0@oxc-project+runtime@0.152.0/helpers/esm/typeof.js', '//#endregion',
        '//#region src/index.ts', '//#endregion',
        '//#region node_modules/sax/lib/sax.js', '//#endregion',
        '//#region node_modules/@scope/pkg/dist/x.js', '//#endregion',
        '//#region node_modules/outer/node_modules/inner/lib/y.js', '//#endregion',
        '//#region node_modules/stranger/index.js', '//#endregion',
        "const s = '//#region node_modules/notaregion/x.js';",
      ].join('\n'),
    });
    expect(gate.regionLibraries(readFileSync(path.join(root, 'node_modules/widget/dist/index.mjs'), 'utf8'))).toEqual(['@scope/pkg', 'inner', 'sax', 'stranger']);
    const records = { widget: { file: 'dist/index.mjs', format: 'regions' as const, libraries: { sax: 'BlueOak-1.0.0', '@scope/pkg': 'MIT', inner: 'ISC', gone: 'MIT' } } };
    const report = bundle({ name: 'widget', licence: 'MIT' });
    const g = gate.runGate({ root, policy: FIXTURE_POLICY, lockfiles: {}, engines: {}, dataAssetFiles: [], vendoredDirs: [], htmlPages: [], exists: () => true, browserModules: report, bundledLibraries: records });
    expect(g.failures.map((r) => [r.subject, r.problems.map((p) => p.kind)])).toEqual([['widget@1.0.0 bundled code', ['bundled-unrecorded']]]);
    expect(g.failures[0].problems[0].message).toBe('node_modules/widget/dist/index.mjs carries stranger, which BUNDLED_LIBRARIES (scripts/licence-check.mjs) does not record: add it with its licence');
    expect(g.warnings).toContain('node_modules/widget/dist/index.mjs no longer carries gone: remove it from BUNDLED_LIBRARIES (and BUNDLED_NOTICES)');
    // Recorded, it passes.
    const ok = gate.runGate({ root, policy: FIXTURE_POLICY, lockfiles: {}, engines: {}, dataAssetFiles: [], vendoredDirs: [], htmlPages: [], exists: () => true, browserModules: report,
      bundledLibraries: { widget: { ...records.widget, libraries: { sax: 'BlueOak-1.0.0', '@scope/pkg': 'MIT', inner: 'ISC', stranger: 'MIT' } } } });
    expect(ok.failures).toEqual([]);
    expect(ok.warnings.filter((w) => /widget/.test(w))).toEqual([]);
  });

  it('a browserify bundle names its libraries in its module maps (void 0 and the package\'s own browser shims are not libraries)', () => {
    const js = '!function(e){}({1:[function(t,e,r){e.exports=[t("lie"),t("./x")];var a=[{},{fake:1}]},{lie:2,"./x":3,stream:void 0,"readable-stream":4,"@s/p":5}],'
      + '2:[function(t,e,r){},{}],3:[function(t,e,r){},{immediate:6}],4:[function(t,e,r){},{}],5:[function(t,e,r){},{}],6:[function(t,e,r){},{}]},{},[1])(1)';
    expect(gate.browserifyLibraries(js)).toEqual(['@s/p', 'immediate', 'lie', 'readable-stream']);
    expect(gate.browserifyLibraries(js, ['readable-stream'])).toEqual(['@s/p', 'immediate', 'lie']);
    const root = path.join(tmp, 'browserify');
    writePackage(root, 'zippy', {
      'package.json': JSON.stringify({ name: 'zippy', version: '1.0.0', license: 'MIT', browser: { './lib/index': './dist/z.js', 'readable-stream': './lib/rs.js', fs: false } }),
      'dist/z.js': js,
    });
    expect(gate.bundledLibrariesOnDisk({ file: 'dist/z.js', format: 'browserify', libraries: {} }, root, 'node_modules/zippy')).toEqual(['@s/p', 'immediate', 'lie']);
    if (installed('node_modules/jszip/dist/jszip.min.js')) {
      expect(gate.bundledLibrariesOnDisk(gate.BUNDLED_LIBRARIES.jszip, APP, 'node_modules/jszip')).toEqual(['immediate', 'lie', 'pako', 'setimmediate']);
    }
  });

  it('a bundle that names nothing is held to the notice its package ships', () => {
    expect(gate.listedLibraries('# Notices\n\n## mtx-decompressor 1.4.2\n\n## Some Standard Definitions\n\n## @s/p 2.0.0-beta.1\n')).toEqual(['@s/p', 'mtx-decompressor']);
    const report = bundle({ name: '@aiden0z/pptx-renderer', version: '1.4.0', licence: 'Apache-2.0' });
    if (!installed('node_modules/@aiden0z/pptx-renderer/THIRD_PARTY_NOTICES.md')) return; // CI's npm ci installs it
    const g = gate.runGate({ root: APP, policy: POLICY, lockfiles: {}, engines: {}, dataAssetFiles: [], vendoredDirs: [], htmlPages: [], exists: () => true, browserModules: report });
    expect(g.results.find((r) => r.name === 'mtx-decompressor')).toMatchObject({ status: 'ok', effective: 'MPL-2.0' });
    const printed = webNotices(report, { root: APP, policy: POLICY });
    expect(printed).toContain('https://github.com/ChristopherVR/mtx-decompressor/archive/refs/tags/v1.4.2.tar.gz');
    expect(printed).toContain('Mozilla Public License');
  });

  it('the gate on the installed docx and jszip (as CI judges them once docx is in the bundle) passes with nothing unread', () => {
    const version = (name: string): string | null => (installed(`node_modules/${name}/package.json`) ? JSON.parse(readFileSync(path.join(APP, 'node_modules', name, 'package.json'), 'utf8')).version : null);
    const docxVersion = version('docx');
    const jszipVersion = version('jszip');
    if (!docxVersion || !jszipVersion) return; // not installed in this checkout: CI's npm ci installs them
    const report = bundle({ name: 'docx', version: docxVersion, licence: 'MIT' }, { name: 'jszip', version: jszipVersion, licence: '(MIT OR GPL-3.0-or-later)' });
    const g = gate.runGate({ root: APP, policy: POLICY, lockfiles: {}, engines: {}, dataAssetFiles: [], vendoredDirs: [], htmlPages: [], exists: () => true, browserModules: report });
    expect(g.failures.map((r) => `${r.subject}: ${r.problems.map((p) => p.message).join('; ')}`)).toEqual([]);
    expect(g.warnings.filter((w) => /BUNDLED_LIBRARIES|could not be read/.test(w))).toEqual([]);
    expect(g.results.find((r) => r.subject === `sax (bundled in docx@${docxVersion})`)).toMatchObject({ status: 'ok', effective: 'BlueOak-1.0.0' });
  });
});

describe('data-asset copyright lines', () => {
  it('a record\'s own copyright lines are printed with it, and the QA fonts name their own authors, not Noto\'s', () => {
    const policy = clone(FIXTURE_POLICY);
    policy.dataAssets.records = [{ name: 'Fixture Display', files: ['x.woff2'], licence: 'OFL-1.1', scope: 'browser', terms: 'OFL-1.1, bundled',
      copyright: ['Copyright 2001 The Fixture Display Authors'], licenceFile: 'public/fonts/LICENSE-OFL.md' }];
    const text = webNotices({ packages: [] }, { root: APP, policy });
    expect(text).toMatch(/^Fixture Display — OFL-1\.1\n {4}Terms: OFL-1\.1, bundled\n {4}Copyright 2001 The Fixture Display Authors$/m);
    const qa = POLICY.dataAssets.records.find((r: { scope: string }) => r.scope === 'qa');
    expect(qa.copyright).toEqual([
      expect.stringMatching(/^Copyright 2010 The Bangers Project Authors/),
      expect.stringMatching(/^Copyright 2014 The Comic Neue Project Authors/),
      expect.stringMatching(/^Copyright 2016 The Inter Project Authors/),
    ]);
    if (!existsSync(path.join(APP, 'qa/fonts/OFL.txt'))) expect(qa.terms).toMatch(/OFL-1\.1 text only/);
  });
});

describe('licenceModules() (vite.config.ts)', () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'licence-modules-'));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it('a real Vite build records the bundled npm packages, writes the report outside dist and emits the notices', async () => {
    const reportFile = path.join(tmp, 'report.json');
    const entry: Plugin = {
      name: 'fixture-entry',
      resolveId: (id) => (id === 'virtual:licence-fixture' ? '\0virtual:licence-fixture' : null),
      load: (id) => (id === '\0virtual:licence-fixture' ? "import { clsx } from 'clsx';\nexport const cls = clsx('a', { b: true });\n" : null),
    };
    const out = (await build({
      configFile: false,
      root: APP,
      logLevel: 'silent',
      publicDir: false,
      plugins: [entry, licenceModules({ root: APP, reportFile })],
      build: { write: false, minify: false, rollupOptions: { input: 'virtual:licence-fixture' } },
    })) as Rollup.RollupOutput;
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    const clsxVersion = JSON.parse(readFileSync(path.join(APP, 'node_modules/clsx/package.json'), 'utf8')).version;
    expect(report.packages).toEqual([{ key: 'node_modules/clsx', name: 'clsx', version: clsxVersion, licence: 'MIT', modules: 1 }]);
    const notices = out.output.find((o) => o.fileName === 'THIRD-PARTY-NOTICES.txt');
    expect(notices?.type).toBe('asset');
    expect(String((notices as Rollup.OutputAsset).source)).toContain(`clsx@${clsxVersion} — MIT`);
    // The report judged by the gate: clsx is browser scope.
    const g = fixtureGate({ lockfiles: { 'package-lock.json': JSON.parse(readFileSync(path.join(APP, 'package-lock.json'), 'utf8')) }, browserModules: report });
    expect(g.results.find((r) => r.name === 'clsx')?.scope).toBe('browser');
  }, 60_000);

  it.skipIf(!existsSync(path.join(APP, 'node_modules/docx/dist/index.mjs')))('a real build of docx and jszip reports only those two (sax and pako are inside their dist files), and its notices carry sax\'s and pako\'s texts', async () => {
    const reportFile = path.join(tmp, 'report-docx.json');
    const entry: Plugin = {
      name: 'fixture-entry',
      resolveId: (id) => (id === 'virtual:licence-docx' ? '\0virtual:licence-docx' : null),
      load: (id) => (id === '\0virtual:licence-docx' ? "import { Document } from 'docx';\nimport JSZip from 'jszip';\nexport const both = [Document, JSZip];\n" : null),
    };
    const out = (await build({
      configFile: false,
      root: APP,
      logLevel: 'silent',
      publicDir: false,
      plugins: [entry, licenceModules({ root: APP, reportFile })],
      build: { write: false, minify: false, rollupOptions: { input: 'virtual:licence-docx' } },
    })) as Rollup.RollupOutput;
    const report = JSON.parse(readFileSync(reportFile, 'utf8'));
    expect(report.packages.map((p: { name: string }) => p.name).sort()).toEqual(['docx', 'jszip']);
    const notices = String((out.output.find((o) => o.fileName === 'THIRD-PARTY-NOTICES.txt') as Rollup.OutputAsset).source);
    expect(blockWith(notices, 'sax — BlueOak-1.0.0').map((b) => b.who.map((w) => w.split('@')[0]))).toEqual([['docx']]);
    expect(blockWith(notices, 'pako — MIT').map((b) => b.who.map((w) => w.split('@')[0]))).toEqual([['docx', 'jszip']]);
    expect(blockWith(notices, 'Jean-loup Gailly and Mark Adler').map((b) => b.who.map((w) => w.split('@')[0]))).toEqual([['docx', 'jszip']]);
    // The gate judges both as browser code and the built notices name both.
    const g = fixtureGate({ lockfiles: { 'package-lock.json': JSON.parse(readFileSync(path.join(APP, 'package-lock.json'), 'utf8')) }, browserModules: report, noticesText: notices });
    expect(['docx', 'jszip'].map((n) => g.results.find((r) => r.name === n && r.scope === 'browser')?.status)).toEqual(['ok', 'ok']);
    expect(g.failures.filter((r) => r.scope === 'browser')).toEqual([]);
  }, 120_000);

  it('worker bundles count as browser code', () => {
    const plugin = licenceModules({ root: APP });
    const worker = plugin.worker();
    const chunk = (ids: string[]) => ({ type: 'chunk', modules: Object.fromEntries(ids.map((id) => [id, {}])) });
    (worker.generateBundle as (this: unknown, o: unknown, b: unknown) => void).call({}, {}, { 'w.js': chunk([path.join(APP, 'node_modules/clsx/dist/clsx.mjs')]) });
    const emitted: { fileName: string; source: string }[] = [];
    (plugin.generateBundle as (this: unknown, o: unknown, b: unknown) => void).call({ emitFile: (f: { fileName: string; source: string }) => emitted.push(f) }, {}, {
      'main.js': chunk([path.join(APP, 'components/x.tsx')]),
      'font.woff2': { type: 'asset', originalFileNames: [path.join(APP, 'node_modules/@fontsource/bangers/files/bangers-latin-400-normal.woff2')] },
    });
    expect(emitted.map((e) => e.fileName)).toEqual(['THIRD-PARTY-NOTICES.txt']);
    expect(emitted[0].source).toMatch(/^clsx@\S+ — MIT$/m);
    expect(emitted[0].source).toMatch(/^@fontsource\/bangers@\S+ — OFL-1\.1$/m);
  });

  it('the app build uses it for the main bundle and for every worker bundle', () => {
    const config = (viteConfig as unknown as (env: { mode: string; command: string }) => { plugins: { name?: string }[]; worker: { plugins: () => { name?: string }[] } })({ mode: 'production', command: 'build' });
    expect(config.plugins.flat().map((p) => p?.name)).toContain('licence-modules');
    expect(config.worker.plugins().map((p) => p?.name)).toEqual(['licence-modules:worker']);
  });
});

describe('the real repository', () => {
  it('passes the gate: lockfiles, data assets, vendored code, CDN scripts and engines (the bundle runs in CI)', () => {
    const g = gate.runGate({ root: APP });
    expect(g.failures.map((r) => `${r.subject}: ${r.problems.map((p) => p.message).join('; ')}`)).toEqual([]);
    expect(g.ok).toBe(true);
    // Known violations are visible, never silent.
    expect(g.known.map((r) => r.name)).toContain('@codesandbox/nodebox');
    // The browser-shipped models are recorded data assets: the two with CC BY 4.0 labels are owner decisions.
    expect(g.known.filter((r) => r.name.startsWith('asset:')).map((r) => r.name).sort()).toEqual(['asset:MediaPipe object detector (EfficientDet-Lite0 int8)', 'asset:YAMNet sound model']);
    expect(g.results.find((r) => r.name === 'asset:MediaPipe pose landmarker (lite)')?.status).toBe('ok');
    expect(gate.scanDataAssets(APP, POLICY)).toEqual(expect.arrayContaining(['public/models/yamnet/yamnet-v1.onnx', 'public/models/mediapipe/efficientdet_lite0-int8-v1.tflite', 'public/models/mediapipe/pose_landmarker_lite-v1.task']));
    for (const r of g.known) expect(r.decision).toMatch(/^owner decision/);
    // Every font in the repo is covered by a record.
    expect(gate.scanDataAssets(APP, POLICY).length).toBeGreaterThan(0);
  });
});

describe('CI wiring and deploy paths', () => {
  const workflow = (name: string) => readFileSync(path.join(REPO, '.github/workflows', name), 'utf8');
  const HAS_GITHUB = existsSync(path.join(REPO, '.github/workflows'));

  it.skipIf(!HAS_GITHUB)('ci.yml builds with the module report and runs the licence gate before the unit tests', () => {
    const ci = workflow('ci.yml');
    const buildAt = ci.indexOf('- name: Build (frontend)');
    const gateAt = ci.indexOf('- name: Licence gate');
    const testsAt = ci.indexOf('- name: Unit tests');
    expect(buildAt).toBeGreaterThan(0);
    expect(gateAt).toBeGreaterThan(buildAt);
    expect(testsAt).toBeGreaterThan(gateAt);
    expect(ci.slice(buildAt, gateAt)).toMatch(/LICENCE_MODULES_OUT: \$\{\{ runner\.temp \}\}\/licence\/browser-modules\.json/);
    expect(ci.slice(gateAt, testsAt)).toMatch(/run: node scripts\/licence-check\.mjs --browser-modules "\$RUNNER_TEMP\/licence\/browser-modules\.json" --require-browser-modules --notices dist\/THIRD-PARTY-NOTICES\.txt/);
  });

  it.skipIf(!HAS_GITHUB)('deploy-api-proxy.yml redeploys the backend when packages/platform-core changes', () => {
    const block = /\n {4}paths:\n((?: {6}(?:- '[^']+'|#.*)\n)+)/.exec(workflow('deploy-api-proxy.yml'))?.[1] ?? '';
    const paths = [...block.matchAll(/- '([^']+)'/g)].map((m) => m[1]);
    expect(paths).toContain('dreamstreamcomicstudio/packages/platform-core/**');
  });
});
