// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => new Map<string, any>());
vi.mock('../store.js', () => ({
  getConnection: vi.fn(async (id: string) => (rows.has(id) ? structuredClone(rows.get(id)) : null)),
  changeConnectionMetadata: vi.fn(async (id: string, change: (current: any) => unknown) => {
    if (rows.has(id)) rows.get(id).metadata = structuredClone(change(structuredClone(rows.get(id).metadata)));
  })
}));

import { createGithubEngine } from './engine.js';
import { GithubError, GithubNeedsApprovalError, type GithubEngine, type GithubFileEdit } from './contract.js';
import { FakeGithub, reply, type FakeRepo } from './github.fake.js';
import { changeConnectionMetadata } from '../store.js';
import { ConnectorAuthError } from '../types.js';

const TOKEN = 'gho_test0000000000000000000000000000';
const NOW = Date.parse('2026-12-30T10:00:00Z');

let github: FakeGithub;
let repo: FakeRepo;
let engine: GithubEngine;

const connect = (over: Partial<Parameters<typeof createGithubEngine>[0]> = {}): GithubEngine =>
  createGithubEngine({
    connection: { id: 'c1', userId: 'u1', connectorId: 'github', accountIdentifier: 'octo', grantedScopes: [], metadata: {} },
    getAccessToken: async () => TOKEN,
    fetchImpl: github.fetch,
    now: () => NOW,
    sleep: async () => {},
    ...over
  });

const allow = (target: FakeRepo, createdHere = false): void => {
  const metadata = rows.get('c1').metadata;
  metadata.github = {
    ...metadata.github,
    workspaces: [...(metadata.github?.workspaces ?? []), { repoId: target.id, repo: target.full, createdHere, grantedAt: '2026-12-01T00:00:00.000Z' }]
  };
};

/** What a promise was rejected with; fails when it was not. */
const refusalOf = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a refusal');
};

const write = (path: string, content: string): GithubFileEdit => ({ path, action: 'write', content });

beforeEach(() => {
  vi.clearAllMocks();
  rows.clear();
  rows.set('c1', { id: 'c1', user_id: 'u1', metadata: { kept: 'yes' } });
  github = new FakeGithub();
  repo = github.addRepo('app', { 'README.md': '# app\n', 'src/a.ts': 'const a = 1;\nconst b = 1;\n', '.github/workflows/ci.yml': 'on: push\n' });
  engine = connect();
});

describe('who may write where', () => {
  it('commits nothing in a repository nobody allowed, and asks for it instead', async () => {
    const err = await refusalOf(engine.commit({ repo: 'octo/app', message: 'Add x', files: [write('x.txt', 'x')] }));
    expect(err).toBeInstanceOf(GithubNeedsApprovalError);
    expect(err.request).toEqual({ kind: 'allow_repo', repo: 'octo/app', private: true });
    for (const attempt of [
      engine.openPull({ repo: 'octo/app', branch: 'x', title: 'X', body: '' }),
      engine.startRun({ repo: 'octo/app', commands: ['true'] })
    ]) {
      expect(await refusalOf(attempt)).toBeInstanceOf(GithubNeedsApprovalError);
    }
    expect(github.writes()).toEqual([]);
  });

  it('knows a repository by its number, so a new one under an allowed name is not allowed', async () => {
    allow(repo);
    github.repos = [];
    github.addRepo('app');
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x')] }))).toBeInstanceOf(GithubNeedsApprovalError);
  });

  it('reads the list of allowed repositories fresh, so one that was taken back is refused in the same turn', async () => {
    allow(repo);
    await engine.commit({ repo: 'octo/app', message: 'One', files: [write('x', '1')] });
    rows.get('c1').metadata.github.workspaces = [];
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'Two', files: [write('x', '2')] }))).toBeInstanceOf(GithubNeedsApprovalError);
  });

  it('does not read the list of another person’s connection', async () => {
    allow(repo);
    rows.get('c1').user_id = 'someone-else';
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x')] }))).toBeInstanceOf(ConnectorAuthError);
  });

  it.each([
    [undefined, 'dreamstream/work'],
    ['main', 'dreamstream/main'],
    ['Add login page', 'dreamstream/add-login-page'],
    ['dreamstream/login', 'dreamstream/login'],
    ['dreamstream-run/abcdef-123456', 'dreamstream/dreamstream-run-abcdef-123456']
  ])('turns the branch %j into %s in a repository that was not created here', async (asked, branch) => {
    allow(repo);
    const main = repo.refs.get('main');
    const done = await engine.commit({ repo: 'octo/app', branch: asked, message: 'Add x', files: [write('x.txt', 'x')] });
    expect(done).toMatchObject({ branch, baseBranch: 'main', branchCreated: true });
    expect(repo.text(branch, 'x.txt')).toBe('x');
    expect(repo.refs.get('main')).toBe(main);
  });

  it('commits to the default branch only when the repository was created from here', async () => {
    allow(repo, true);
    const usual = await engine.commit({ repo: 'octo/app', message: 'Add x', files: [write('x.txt', 'x')] });
    expect(usual).toMatchObject({ branch: 'main', branchCreated: false });
    const named = await engine.commit({ repo: 'octo/app', branch: 'main', message: 'Add y', files: [write('y.txt', 'y')] });
    expect(named.branch).toBe('main');
    const other = await engine.commit({ repo: 'octo/app', branch: 'release', message: 'Add z', files: [write('z.txt', 'z')] });
    expect(other.branch).toBe('dreamstream/release');
  });

  it('leaves a default branch alone even when it looks like one of the agent’s', async () => {
    const odd = github.addRepo('odd');
    odd.refs.set('dreamstream/work', odd.refs.get('main') as string);
    odd.defaultBranch = 'dreamstream/work';
    allow(odd);
    expect(await refusalOf(engine.commit({ repo: 'octo/odd', message: 'm', files: [write('x', 'x')] }))).toMatchObject({ problem: 'invalid' });
    expect(github.writes()).toEqual([]);
  });

  it('refuses an archived repository and one the account cannot push to before asking anyone', async () => {
    repo.push = false;
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x')] }))).toMatchObject({ problem: 'forbidden' });
    repo.archived = true;
    expect(await refusalOf(connect().commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x')] }))).toMatchObject({ problem: 'archived' });
  });
});

describe('commits', () => {
  beforeEach(() => allow(repo));

  it('writes, edits and deletes in one commit and says what changed', async () => {
    const before = repo.refs.get('main');
    const done = await engine.commit({
      repo: 'https://github.com/octo/app',
      message: 'Tidy up',
      files: [
        write('docs/new.md', 'one\ntwo\n'),
        { path: 'src/a.ts', action: 'edit', edits: [{ find: 'const a = 1;', replace: 'const a = 2;' }, { find: 'const b = 1;', replace: '' }] },
        { path: 'README.md', action: 'delete' }
      ]
    });
    expect(repo.text(done.branch, 'docs/new.md')).toBe('one\ntwo\n');
    expect(repo.text(done.branch, 'src/a.ts')).toBe('const a = 2;\n\n');
    expect(repo.text(done.branch, 'README.md')).toBeNull();
    expect(done.changes).toEqual([
      { path: 'docs/new.md', status: 'added', additions: 2, deletions: 0 },
      { path: 'src/a.ts', status: 'modified', additions: 1, deletions: 2 },
      { path: 'README.md', status: 'deleted', additions: 0, deletions: 1 }
    ]);
    expect(repo.commits.get(done.sha)).toMatchObject({ parents: [before], message: 'Tidy up' });
    expect(done.repo).toMatchObject({ id: repo.id, repo: 'octo/app', defaultBranch: 'main' });
    expect(done.repo).not.toHaveProperty('mergeMethods');
  });

  it('puts the next commit on top of the last one', async () => {
    const one = await engine.commit({ repo: 'octo/app', branch: 'login', message: 'One', files: [write('x', '1')] });
    const two = await engine.commit({ repo: 'octo/app', branch: 'login', message: 'Two', files: [write('y', '2')] });
    expect(two.branchCreated).toBe(false);
    expect(repo.commits.get(two.sha)?.parents).toEqual([one.sha]);
    expect(repo.text('dreamstream/login', 'x')).toBe('1');
  });

  it('starts a new branch from the branch it is told to', async () => {
    repo.refs.set('next', repo.refs.get('main') as string);
    repo.pushFrom('main', { late: 'x' });
    repo.pushFrom('next', { 'only-next': 'n' });
    const done = await engine.commit({ repo: 'octo/app', branch: 'fix', baseBranch: 'next', message: 'Fix', files: [write('x', '1')] });
    expect(done.baseBranch).toBe('next');
    expect(repo.text('dreamstream/fix', 'only-next')).toBe('n');
    expect(repo.text('dreamstream/fix', 'late')).toBeNull();
    const err = await refusalOf(engine.commit({ repo: 'octo/app', branch: 'other', baseBranch: 'nope', message: 'Fix', files: [write('x', '1')] }));
    expect(err).toMatchObject({ problem: 'not_found', message: expect.stringContaining('nope') });
  });

  it.each([
    ['is not there', 'const c = 1;', '0 times'],
    ['is there more than once', ' = 1;', '2 times']
  ])('refuses an edit whose text %s, naming the file and how often it was found', async (_why, find, times) => {
    const err = await refusalOf(
      engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x'), { path: 'src/a.ts', action: 'edit', edits: [{ find, replace: 'y' }] }] })
    );
    expect(err).toBeInstanceOf(GithubError);
    expect(err.problem).toBe('invalid');
    expect(err.message).toContain('src/a.ts');
    expect(err.message).toContain(times);
    expect(github.writes()).toEqual([]);
  });

  it('counts overlapping places, so an ambiguous edit is never guessed at', async () => {
    repo.pushFrom('main', { 'o.txt': 'aaa' });
    const err = await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'o.txt', action: 'edit', edits: [{ find: 'aa', replace: 'b' }] }] }));
    expect(err.message).toContain('2 times');
  });

  it('edits a file with Windows line ends quoted with plain ones, and keeps its line ends and byte order mark', async () => {
    repo.pushFrom('main', { 'win.txt': '\ufeffone\r\ntwo\r\nthree\r\n' });
    const done = await engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'win.txt', action: 'edit', edits: [{ find: 'one\ntwo', replace: 'uno\ndos' }] }] });
    expect(repo.text(done.branch, 'win.txt')).toBe('\ufeffuno\r\ndos\r\nthree\r\n');
  });

  it('takes the replacement as it is written, without reading $ signs in it', async () => {
    const done = await engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'README.md', action: 'edit', edits: [{ find: '# app', replace: "$& $1 $$ $'" }] }] });
    expect(repo.text(done.branch, 'README.md')).toBe("$& $1 $$ $'\n");
  });

  it('keeps an executable file executable and makes an empty file', async () => {
    repo.pushFrom('main', { 'run.sh': { mode: '100755', content: 'echo 1\n' } });
    const done = await engine.commit({ repo: 'octo/app', message: 'm', files: [write('run.sh', 'echo 2\n'), write('.keep', '')] });
    expect(repo.filesAt(done.branch).get('run.sh')?.mode).toBe('100755');
    expect(repo.text(done.branch, '.keep')).toBe('');
  });

  it('refuses links, submodules, folders, and paths below a file', async () => {
    repo.pushFrom('main', {
      link: { mode: '120000', content: '.github/workflows' },
      module: { mode: '160000', sha: 'a'.repeat(40) }
    });
    for (const path of ['link', 'link/evil.yml', 'module', 'src', 'README.md/x', '../up', '.git/config']) {
      const err = await refusalOf(connect().commit({ repo: 'octo/app', message: 'm', files: [write(path, 'x')] }));
      expect(err, path).toMatchObject({ problem: 'invalid' });
    }
    expect(github.writes()).toEqual([]);
  });

  it('refuses to edit a binary file or delete one that is not there', async () => {
    repo.pushFrom('main', { 'logo.png': Buffer.from([0x89, 0x50, 0, 1, 2]) });
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'logo.png', action: 'edit', edits: [{ find: 'P', replace: 'Q' }] }] }))).toMatchObject({
      message: expect.stringContaining('not a text file')
    });
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'gone', action: 'delete' }] }))).toMatchObject({
      message: expect.stringContaining('gone is not in this branch')
    });
  });

  it('says so when nothing would change, without a commit', async () => {
    const err = await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('README.md', '# app\n')] }));
    expect(err).toMatchObject({ problem: 'invalid', message: expect.stringContaining('Nothing would change') });
    expect(github.writes()).toEqual([]);
  });

  it('caps the number and the size of the files', async () => {
    const many = Array.from({ length: 101 }, (_, i) => write(`f${i}`, 'x'));
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: many }))).toMatchObject({ problem: 'invalid' });
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('big', 'x'.repeat(1_000_001))] }))).toMatchObject({ message: expect.stringContaining('big') });
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', '1'), write('./x', '2')] }))).toMatchObject({ message: expect.stringContaining('twice') });
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: '  ', files: [write('x', '1')] }))).toMatchObject({ problem: 'invalid' });
  });

  it('does the change again on top of somebody else’s push, and loses neither', async () => {
    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'One', files: [write('x', '1')] });
    let pushes = 0;
    github.onRequest = (request) => {
      if (request.method === 'PATCH' && request.path.endsWith('dreamstream/login') && pushes++ < 2) {
        repo.pushFrom('dreamstream/login', { [`theirs-${pushes}`]: 'theirs', 'src/a.ts': `const a = 1;\nconst b = ${pushes + 1};\n` });
      }
    };
    const done = await engine.commit({
      repo: 'octo/app',
      branch: 'login',
      message: 'Two',
      files: [{ path: 'src/a.ts', action: 'edit', edits: [{ find: 'const a = 1;', replace: 'const a = 9;' }] }]
    });
    expect(repo.refs.get('dreamstream/login')).toBe(done.sha);
    expect(repo.text('dreamstream/login', 'src/a.ts')).toBe('const a = 9;\nconst b = 3;\n');
    expect(repo.text('dreamstream/login', 'theirs-2')).toBe('theirs');
  });

  it('gives up after a few tries with "conflict", and never pushes by force', async () => {
    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'One', files: [write('x', '1')] });
    github.onRequest = (request) => {
      if (request.method === 'PATCH') repo.pushFrom('dreamstream/login', { theirs: String(Math.random()) });
    };
    const err = await refusalOf(engine.commit({ repo: 'octo/app', branch: 'login', message: 'Two', files: [write('x', '2')] }));
    expect(err).toMatchObject({ problem: 'conflict' });
    const moves = github.seen.filter((r) => r.method === 'PATCH');
    expect(moves.length).toBeGreaterThan(2);
    for (const move of moves) expect(move.body.force).toBe(false);
  });

  it('uses the branch somebody else created in the same moment', async () => {
    let raced = false;
    github.onRequest = (request) => {
      if (request.method === 'POST' && request.path.endsWith('/git/refs') && !raced) {
        raced = true;
        repo.refs.set('dreamstream/login', repo.refs.get('main') as string);
        repo.pushFrom('dreamstream/login', { theirs: 't' });
      }
    };
    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'm', files: [write('x', '1')] });
    expect(repo.text('dreamstream/login', 'theirs')).toBe('t');
    expect(repo.text('dreamstream/login', 'x')).toBe('1');
  });

  it('notices that the branch did move when only GitHub’s answer was lost', async () => {
    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'One', files: [write('x', '1')] });
    github.onRequest = (request) => {
      if (request.method !== 'PATCH') return;
      repo.refs.set('dreamstream/login', request.body.sha);
      throw new TypeError('socket hang up');
    };
    const done = await engine.commit({ repo: 'octo/app', branch: 'login', message: 'Two', files: [write('x', '2')] });
    expect(repo.refs.get('dreamstream/login')).toBe(done.sha);
  });

  it('finds files in a repository too large for one listing', async () => {
    repo.treesTruncated = true;
    const done = await engine.commit({
      repo: 'octo/app',
      message: 'm',
      files: [{ path: 'src/a.ts', action: 'edit', edits: [{ find: 'const a = 1;', replace: 'const a = 5;' }] }, write('src/deep/new.ts', 'n')]
    });
    expect(repo.text(done.branch, 'src/a.ts')).toContain('const a = 5;');
    expect(done.changes.map((c) => c.status)).toEqual(['modified', 'added']);
  });

  it('works in a repository with more files than GitHub lists at once', async () => {
    const many = Array.from({ length: 65_000 }, (_, i) => [`generated/the-client-model-of-the-request-${i}.generated.ts`, '']);
    repo.pushFrom('main', { ...Object.fromEntries(many), 'zz/last.ts': 'const z = 1;\n' });
    let size = 0;
    const measured: typeof fetch = async (url, init) => {
      const res = await github.fetch(url, init);
      if (String(url).includes('recursive=1')) size = Math.max(size, (await res.clone().arrayBuffer()).byteLength);
      return res;
    };
    const big = connect({ fetchImpl: measured });

    const tree = await big.tree({ repo: 'octo/app' });
    expect(tree.truncated).toBe(true);
    expect(tree.files).toHaveLength(5_000);
    expect(size).toBeGreaterThan(12_000_000);
    expect(await big.read({ repo: 'octo/app', files: [{ path: 'zz/last.ts' }] })).toMatchObject([{ ok: true, text: 'const z = 1;\n' }]);
    const done = await big.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'zz/last.ts', action: 'edit', edits: [{ find: '1', replace: '2' }] }] });
    expect(repo.text(done.branch, 'zz/last.ts')).toBe('const z = 2;\n');
    const run = await big.startRun({ repo: 'octo/app', commands: ['true'], directory: 'zz' });
    expect(repo.text(`dreamstream-run/${run.runId}`, '.github/workflows/ci.yml')).toBeNull();
  }, 30_000);
});

describe('a repository without a commit', () => {
  let empty: FakeRepo;

  beforeEach(() => {
    empty = github.addRepo('empty', {});
  });

  it('says on the card that allowing it adds a README, and works like any other after that', async () => {
    const files = [write('src/a.ts', 'x')];
    const err = await refusalOf(engine.commit({ repo: 'octo/empty', message: 'm', files }));
    expect(err).toBeInstanceOf(GithubNeedsApprovalError);
    expect(err.request).toEqual({ kind: 'allow_repo', repo: 'octo/empty', private: true, empty: true });
    expect(github.writes()).toEqual([]);

    expect(await engine.approve(err.request)).toEqual({ kind: 'allow_repo', repo: 'octo/empty', htmlUrl: 'https://github.com/octo/empty', branch: 'main' });
    expect(github.writes().map((r) => `${r.method} ${r.path}`)).toEqual(['PUT /repos/octo/empty/contents/README.md']);
    expect(empty.text('main', 'README.md')).toBe('# empty\n');

    const done = await engine.commit({ repo: 'octo/empty', message: 'm', files });
    expect(done).toMatchObject({ branch: 'dreamstream/work', baseBranch: 'main' });
    expect((await engine.startRun({ repo: 'octo/empty', commands: ['true'] })).branch).toBe('dreamstream/work');
    expect((await engine.openPull({ repo: 'octo/empty', branch: 'work', title: 'T', body: '' })).base).toBe('main');
    expect([...empty.filesAt('main').keys()]).toEqual(['README.md']);
  });

  it('asks for the README on a card of its own when the repository was allowed without that word', async () => {
    await engine.approve({ kind: 'allow_repo', repo: 'octo/empty' });
    expect(github.writes()).toEqual([]);
    for (const attempt of [
      engine.commit({ repo: 'octo/empty', message: 'm', files: [write('x', 'x')] }),
      engine.startRun({ repo: 'octo/empty', commands: ['true'] }),
      engine.openPull({ repo: 'octo/empty', branch: 'x', title: 'T', body: '' })
    ]) {
      expect(await refusalOf(attempt)).toMatchObject({ name: 'GithubNeedsApprovalError', request: { kind: 'allow_repo', repo: 'octo/empty', empty: true } });
    }
  });

  it('leaves the README out when somebody’s first commit came first', async () => {
    const request = { kind: 'allow_repo' as const, repo: 'octo/empty', empty: true };
    github.onRequest = (r) => {
      if (r.method === 'PUT') empty.pushFrom('main', { 'README.md': 'theirs' });
    };
    await engine.approve(request);
    expect(empty.text('main', 'README.md')).toBe('theirs');
    github.seen = [];
    await engine.approve(request);
    expect(github.writes()).toEqual([]);
    expect(await engine.workspaces()).toHaveLength(1);
  });

  it('allows nothing when the README could not be added', async () => {
    github.onRequest = (r) => (r.method === 'PUT' ? reply(403, { message: 'Resource not accessible by personal access token' }) : undefined);
    expect(await refusalOf(engine.approve({ kind: 'allow_repo', repo: 'octo/empty', empty: true }))).toMatchObject({ problem: 'forbidden' });
    expect(await engine.workspaces()).toEqual([]);
  });

  it('says to a reader that nothing is there yet, and what happens next', async () => {
    for (const attempt of [engine.tree({ repo: 'octo/empty' }), engine.read({ repo: 'octo/empty', files: [{ path: 'x' }] })]) {
      expect(await refusalOf(attempt)).toMatchObject({ problem: 'empty_repo', message: expect.stringContaining('card whose button adds a README') });
    }
  });

  it('waits for the first commit of a repository it has just made, however slow GitHub is with it', async () => {
    let clock = NOW;
    const slow = connect({ now: () => clock, sleep: async (ms) => void (clock += ms) });
    github.looksBeforeFirstCommit = 7;
    await slow.approve({ kind: 'create_repo', name: 'new-app', private: true });
    const made = github.repos.at(-1) as FakeRepo;
    expect(clock - NOW).toBeGreaterThan(5_000);
    made.looksBeforeFirstCommit = 6;
    expect((await slow.commit({ repo: 'octo/new-app', message: 'm', files: [write('x', 'x')] })).branch).toBe('main');

    // One that never gets it is not waited for again and again.
    made.looksBeforeFirstCommit = 1_000;
    clock += 60 * 60_000;
    const before = clock;
    expect(await refusalOf(slow.commit({ repo: 'octo/new-app', message: 'm', files: [write('y', 'y')] }))).toMatchObject({ request: { kind: 'allow_repo', empty: true } });
    expect(clock).toBe(before);
  });
});

describe('files GitHub runs by itself', () => {
  beforeEach(() => allow(repo));

  it.each(['.github/workflows/deploy.yml', '.github/actions/x/action.yml', '.GitHub/Workflows/x.yml'])('never commits %s without the person', async (path) => {
    const err = await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write(path, 'on: push\n')] }));
    expect(err).toBeInstanceOf(GithubNeedsApprovalError);
    expect(github.writes()).toEqual([]);
  });

  it('shows the whole new text of every file of that commit, and commits none of it', async () => {
    const err = await refusalOf(
      engine.commit({
        repo: 'octo/app',
        branch: 'ci',
        message: 'New CI',
        files: [
          { path: '.github/workflows/ci.yml', action: 'edit', edits: [{ find: 'push', replace: 'pull_request' }] },
          { path: 'src/a.ts', action: 'edit', edits: [{ find: 'const a = 1;', replace: 'const a = 3;' }] },
          { path: 'README.md', action: 'delete' }
        ]
      })
    );
    expect(err.request).toEqual({
      kind: 'commit_automation',
      repo: 'octo/app',
      branch: 'dreamstream/ci',
      message: 'New CI',
      files: [
        { path: '.github/workflows/ci.yml', content: 'on: pull_request\n' },
        { path: 'src/a.ts', content: 'const a = 3;\nconst b = 1;\n' },
        { path: 'README.md', content: null }
      ]
    });
    expect(repo.refs.has('dreamstream/ci')).toBe(false);
    expect(github.writes()).toEqual([]);

    const done = await engine.approve(err.request);
    expect(done).toMatchObject({ kind: 'commit_automation', repo: 'octo/app', branch: 'dreamstream/ci', htmlUrl: `https://github.com/octo/app/commit/${done.sha}` });
    expect(repo.text('dreamstream/ci', '.github/workflows/ci.yml')).toBe('on: pull_request\n');
    expect(repo.text('dreamstream/ci', 'README.md')).toBeNull();
  });

  it('says on the card when the new branch starts somewhere other than the default branch, and starts it there', async () => {
    repo.refs.set('next', repo.refs.get('main') as string);
    repo.pushFrom('next', { 'only-next': 'n' });
    const err = await refusalOf(engine.commit({ repo: 'octo/app', branch: 'ci', baseBranch: 'next', message: 'm', files: [write('.github/workflows/x.yml', 'x')] }));
    expect(err.request.baseBranch).toBe('next');
    expect(err.request.files.map((f: any) => f.path)).toEqual(['.github/workflows/x.yml']);
    await engine.approve(err.request);
    expect(repo.text('dreamstream/ci', 'only-next')).toBe('n');
  });

  describe('on a branch that starts somewhere else', () => {
    const ask = (over: Partial<Parameters<GithubEngine['commit']>[0]> = {}) =>
      engine.commit({ repo: 'octo/app', branch: 'fix', baseBranch: 'legacy', message: 'Fix', files: [write('README.md', '# App\n')], ...over });

    beforeEach(() => {
      repo.pushFrom('main', { '.github/workflows/scan.yml': 'on: push\n', '.github/actions/setup/action.yml': 'name: new\n' });
      repo.pushFrom('legacy', {
        'README.md': '# old\n',
        '.github/CODEOWNERS': '* @octo\n',
        '.github/workflows/ci.yml': 'on: push\n',
        '.github/workflows/deploy.yml': 'on: push\njobs: {}\n',
        '.github/actions/setup/action.yml': 'name: old\n'
      });
    });

    it('shows every one of those files that differs from the default branch, next to the commit itself, and commits nothing', async () => {
      const err = await refusalOf(ask());
      expect(err).toBeInstanceOf(GithubNeedsApprovalError);
      expect(err.message).toContain('start the branch from main');
      expect(err.request).toMatchObject({ kind: 'commit_automation', branch: 'dreamstream/fix', baseBranch: 'legacy', message: 'Fix' });
      expect(err.request.files[0]).toEqual({ path: 'README.md', content: '# App\n' });
      expect(new Map(err.request.files.slice(1).map((f: any) => [f.path, f.content]))).toEqual(
        new Map([
          ['.github/workflows/deploy.yml', 'on: push\njobs: {}\n'],
          ['.github/actions/setup/action.yml', 'name: old\n'],
          ['.github/workflows/scan.yml', null]
        ])
      );
      expect(github.writes()).toEqual([]);

      const done = await engine.approve(err.request);
      expect(done.branch).toBe('dreamstream/fix');
      expect([...repo.filesAt('dreamstream/fix').keys()].sort()).toEqual([...repo.filesAt('legacy').keys()].sort());
      expect(repo.text('dreamstream/fix', 'README.md')).toBe('# App\n');
      expect(github.seen.filter((r) => r.method === 'POST' && r.path.endsWith('/git/trees')).at(-1)?.body.tree.map((e: any) => e.path)).toEqual(['README.md']);
    });

    it('shows them in a repository too large for one listing, and from another work branch', async () => {
      repo.refs.set('dreamstream/old', repo.refs.get('legacy') as string);
      repo.treesTruncated = true;
      const listing = github.fetch;
      // Only the whole repository is too large to list; its .github folder is not.
      github.fetch = async (url, init) => {
        const root = [...repo.commits.values()].some((c) => String(url).includes(`/trees/${c.tree}`));
        repo.treesTruncated = root;
        return listing(url, init);
      };
      engine = connect();
      const err = await refusalOf(ask({ baseBranch: 'dreamstream/old' }));
      expect(err.request.baseBranch).toBe('dreamstream/old');
      expect(err.request.files.map((f: any) => f.path).slice(1).sort()).toEqual(['.github/actions/setup/action.yml', '.github/workflows/deploy.yml', '.github/workflows/scan.yml']);
    });

    it('counts a file that the commit names but leaves as it is there', async () => {
      const err = await refusalOf(ask({ files: [write('README.md', '# App\n'), write('.github/workflows/deploy.yml', 'on: push\njobs: {}\n')] }));
      expect(err.request.files.map((f: any) => f.path)).toContain('.github/workflows/deploy.yml');
    });

    it.each([
      ['the branch it starts from', 'legacy'],
      ['the default branch', 'main']
    ])('starts nothing once %s has another such file than the card showed', async (_what, branch) => {
      const { request } = await refusalOf(ask());
      repo.pushFrom(branch, { '.github/workflows/late.yml': 'on: push\n' });
      github.seen = [];
      expect(await refusalOf(engine.approve(request))).toMatchObject({ problem: 'conflict', message: expect.stringContaining('.github/workflows/late.yml') });
      expect(await refusalOf(engine.approve({ ...request, files: request.files.slice(0, 1) }))).toMatchObject({ problem: 'conflict' });
      expect(github.writes()).toEqual([]);
    });

    it('commits what the card showed, whatever the branch says by then', async () => {
      const { request } = await refusalOf(ask());
      repo.pushFrom('legacy', { '.github/workflows/deploy.yml': 'on: schedule\n' });
      await engine.approve(request);
      expect(repo.text('dreamstream/fix', '.github/workflows/deploy.yml')).toBe('on: push\njobs: {}\n');
    });

    it.each([
      ['a link', { mode: '120000', content: '../../deploy.yml' }],
      ['not text', Buffer.from([1, 0, 2])]
    ])('refuses one that is %s, which no card can show', async (_what, file) => {
      repo.pushFrom('legacy', { '.github/workflows/odd.yml': file });
      expect(await refusalOf(ask())).toMatchObject({ problem: 'invalid', message: expect.stringContaining('Start the branch from main') });
      repo.pushFrom('legacy', { '.github/workflows/odd.yml': null, '.github/actions': { mode: '120000', content: '../tools' }, '.github/actions/setup/action.yml': null });
      expect(await refusalOf(ask())).toMatchObject({ problem: 'invalid', message: expect.stringContaining('.github/actions') });
      expect(github.writes()).toEqual([]);
    });

    it('asks nothing when they are the same, or when the work branch is already there', async () => {
      repo.refs.set('next', repo.refs.get('main') as string);
      repo.pushFrom('next', { 'only-next': 'n' });
      expect((await ask({ branch: 'one', baseBranch: 'next' })).branch).toBe('dreamstream/one');
      repo.refs.set('dreamstream/two', repo.refs.get('legacy') as string);
      expect((await ask({ branch: 'two', baseBranch: 'legacy' })).branchCreated).toBe(false);
    });
  });

  it('never starts from the branch of a run, runs it, or sends a pull request there', async () => {
    const run = await engine.startRun({ repo: 'octo/app', commands: ['true'] });
    const baseBranch = `dreamstream-run/${run.runId}`;
    await engine.commit({ repo: 'octo/app', branch: 'x', message: 'm', files: [write('x', 'x')] });
    github.seen = [];
    for (const attempt of [
      engine.commit({ repo: 'octo/app', branch: 'fix', baseBranch, message: 'm', files: [write('x', 'x')] }),
      engine.approve({ kind: 'commit_automation', repo: 'octo/app', branch: 'dreamstream/fix', baseBranch, message: 'm', files: [{ path: '.github/workflows/x.yml', content: 'x' }] }),
      engine.startRun({ repo: 'octo/app', branch: baseBranch, commands: ['true'] }),
      engine.openPull({ repo: 'octo/app', branch: 'x', baseBranch, title: 'T', body: '' })
    ]) {
      expect(await refusalOf(attempt)).toMatchObject({ problem: 'invalid', message: expect.stringContaining('temporary branch') });
    }
    expect(github.writes()).toEqual([]);
  });

  it('refuses a card too long to read', async () => {
    const files = [write('.github/workflows/x.yml', 'x'), write('big.txt', 'x'.repeat(200_001))];
    expect(await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files }))).toMatchObject({ problem: 'invalid' });
  });

  it('still needs the grant and an allowed branch once the button is pressed', async () => {
    const request = { kind: 'commit_automation' as const, repo: 'octo/app', branch: 'main', message: 'm', files: [{ path: '.github/workflows/x.yml', content: 'x' }] };
    expect(await refusalOf(engine.approve(request))).toMatchObject({ problem: 'invalid' });
    rows.get('c1').metadata.github.workspaces = [];
    expect(await refusalOf(engine.approve({ ...request, branch: 'dreamstream/x' }))).toBeInstanceOf(GithubNeedsApprovalError);
    expect(github.writes()).toEqual([]);
  });
});

describe('pull requests', () => {
  beforeEach(async () => {
    allow(repo);
    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'One', files: [write('x', '1')] });
  });

  it('opens a draft, then updates that one instead of opening a second', async () => {
    const first = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: 'Adds it' });
    expect(first).toMatchObject({ number: 1, draft: true, state: 'open', head: 'dreamstream/login', base: 'main', headSha: repo.refs.get('dreamstream/login') });
    const second = await engine.openPull({ repo: 'octo/app', branch: 'dreamstream/login', title: 'Login page', body: 'Adds the page' });
    expect(second).toMatchObject({ number: 1, title: 'Login page', body: 'Adds the page' });
    expect(repo.pulls).toHaveLength(1);
  });

  it('opens an ordinary one where the repository has no drafts', async () => {
    repo.draftsSupported = false;
    expect(await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: '' })).toMatchObject({ draft: false, state: 'open' });
  });

  it('explains a branch that does not exist or has nothing new', async () => {
    expect(await refusalOf(engine.openPull({ repo: 'octo/app', branch: 'nope', title: 'T', body: '' }))).toMatchObject({ problem: 'not_found' });
    repo.refs.set('dreamstream/same', repo.refs.get('main') as string);
    expect(await refusalOf(engine.openPull({ repo: 'octo/app', branch: 'same', title: 'T', body: '' }))).toMatchObject({ message: expect.stringContaining('nothing to propose') });
  });

  it('goes into the branch it is told to, and keeps it when a later update names none', async () => {
    repo.refs.set('develop', repo.refs.get('main') as string);
    repo.pushFrom('develop', { 'unreleased.txt': 'not yet' });
    await engine.commit({ repo: 'octo/app', branch: 'fix', baseBranch: 'develop', message: 'Fix', files: [write('y', '1')] });
    const first = await engine.openPull({ repo: 'octo/app', branch: 'fix', baseBranch: 'develop', title: 'Fix', body: '' });
    expect(first).toMatchObject({ number: 1, base: 'develop' });
    expect(repo.pullChanges(repo.pulls[0]).map((f) => f.filename)).toEqual(['y']);
    expect(await engine.openPull({ repo: 'octo/app', branch: 'fix', title: 'Fix it', body: '' })).toMatchObject({ number: 1, base: 'develop', title: 'Fix it' });
    expect(await engine.openPull({ repo: 'octo/app', branch: 'fix', baseBranch: 'main', title: 'Fix it', body: '' })).toMatchObject({ number: 1, base: 'main' });
    expect(repo.pulls).toHaveLength(1);
  });

  it('updates the one into the branch that was named when a branch has several', async () => {
    repo.refs.set('develop', repo.refs.get('main') as string);
    const main = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Main', body: '' });
    repo.pulls.push({ ...repo.pulls[0], number: 2, node_id: 'PR_2', base: 'develop' });
    expect(await engine.openPull({ repo: 'octo/app', branch: 'login', baseBranch: 'develop', title: 'Develop', body: '' })).toMatchObject({ number: 2, base: 'develop' });
    expect(repo.pulls[0]).toMatchObject({ number: main.number, title: 'Main', base: 'main' });
  });

  it('refuses a branch to go into that is not there, or is the same one', async () => {
    const sha = repo.refs.get('main') as string;
    for (const [baseBranch, problem] of [['nope', 'not_found'], [sha, 'not_found'], ['heads/main', 'not_found'], ['octo:main', 'not_found'], ['dreamstream/login', 'invalid']]) {
      expect(await refusalOf(engine.openPull({ repo: 'octo/app', branch: 'login', baseBranch, title: 'T', body: '' })), baseBranch).toMatchObject({ problem });
    }
    expect(repo.pulls).toEqual([]);
  });

  it('merges a draft only at the commit the card showed', async () => {
    const pull = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: '' });
    const card = { kind: 'merge_pull' as const, repo: 'octo/app', number: pull.number, title: pull.title, headSha: pull.headSha, baseBranch: 'main', draft: true };

    await engine.commit({ repo: 'octo/app', branch: 'login', message: 'More', files: [write('x', '2')] });
    const err = await refusalOf(engine.approve(card));
    expect(err).toMatchObject({ problem: 'conflict', message: expect.stringContaining('new commits') });
    expect(repo.pulls[0]).toMatchObject({ draft: true, merged: false });

    const fresh = { ...card, headSha: repo.refs.get('dreamstream/login') as string };
    const done = await engine.approve(fresh);
    expect(done).toMatchObject({ kind: 'merge_pull', number: 1, sha: repo.refs.get('main'), htmlUrl: 'https://github.com/octo/app/pull/1' });
    expect(github.seen.find((r) => r.path.endsWith('/merge'))?.body.sha).toBe(fresh.headSha);
    // Pressed a second time: it is merged, which is what was asked for.
    expect(await engine.approve(fresh)).toMatchObject({ sha: done.sha });
  });

  it('refuses a pull request that now goes into another branch, and uses a merge method the repository has', async () => {
    const pull = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: '' });
    const card = { kind: 'merge_pull' as const, repo: 'octo/app', number: pull.number, title: pull.title, headSha: pull.headSha, baseBranch: 'release' };
    expect(await refusalOf(engine.approve(card))).toMatchObject({ problem: 'conflict' });
    repo.allowMergeCommit = false;
    await engine.approve({ ...card, baseBranch: 'main' });
    expect(github.seen.find((r) => r.path.endsWith('/merge'))?.body.merge_method).toBe('squash');
  });

  it('merges another way, at the same commit, when the branch does not take the first one', async () => {
    const pull = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: '' });
    const card = { kind: 'merge_pull' as const, repo: 'octo/app', number: pull.number, title: pull.title, headSha: pull.headSha, baseBranch: 'main' };
    repo.linearHistory = true;
    await engine.approve(card);
    expect(github.seen.filter((r) => r.path.endsWith('/merge')).map((r) => r.body)).toEqual([
      { sha: pull.headSha, merge_method: 'merge' },
      { sha: pull.headSha, merge_method: 'squash' }
    ]);
    expect(repo.text('main', 'x')).toBe('1');
  });

  it('gives every reason when no way of merging is taken, and asks once when the way is not the reason', async () => {
    const pull = await engine.openPull({ repo: 'octo/app', branch: 'login', title: 'Login', body: '' });
    const card = { kind: 'merge_pull' as const, repo: 'octo/app', number: pull.number, title: pull.title, headSha: pull.headSha, baseBranch: 'main' };
    github.onRequest = (r) =>
      r.path.endsWith('/merge') ? reply(405, { message: r.body.merge_method === 'merge' ? 'No merge commits here.' : 'At least 1 approving review is required.' }) : undefined;
    expect(await refusalOf(engine.approve(card))).toMatchObject({ problem: 'conflict', message: expect.stringMatching(/No merge commits here\. At least 1 approving review is required\.$/) });
    expect(github.seen.filter((r) => r.path.endsWith('/merge'))).toHaveLength(3);
    github.seen = [];
    github.onRequest = (r) => (r.path.endsWith('/merge') ? reply(405, { message: 'Pull Request is not mergeable' }) : undefined);
    expect(await refusalOf(engine.approve(card))).toMatchObject({ problem: 'conflict' });
    expect(github.seen.filter((r) => r.path.endsWith('/merge'))).toHaveLength(1);
  });
});

describe('a pull request with files GitHub runs by itself', () => {
  /** A pull request from somebody's own branch. */
  const pullWith = (changes: Parameters<FakeRepo['pushFrom']>[1]): number => {
    allow(repo);
    repo.pushFrom('main', { '.github/actions/a/action.yml': 'name: a\n' });
    repo.refs.set('theirs', repo.refs.get('main') as string);
    repo.pushFrom('theirs', changes);
    // What the target branch gets later is no change of this pull request.
    repo.pushFrom('main', { '.github/workflows/later.yml': 'on: push\n' });
    repo.pulls.push({ number: 1, node_id: 'PR_1', title: 'Small fix', body: '', draft: true, state: 'open', merged: false, merge_commit_sha: null, head: 'theirs', base: 'main' });
    return 1;
  };
  const cardFor = async (number: number) => {
    const { title, headSha, base, automationPaths, filesTruncated } = await engine.pull({ repo: 'octo/app', number });
    return { kind: 'merge_pull' as const, repo: 'octo/app', number, title, headSha, baseBranch: base, automationPaths, filesTruncated };
  };

  it('names each of them, and both names of one that moved', async () => {
    const number = pullWith({
      'src/a.ts': 'x',
      '.github/CODEOWNERS': '* @octo\n',
      '.github/workflows/new.yml': 'on: pull_request\n',
      '.github/workflows/ci.yml': null,
      'old/action.yml': 'name: a\n',
      '.github/actions/a/action.yml': null
    });
    expect(await engine.pull({ repo: 'octo/app', number })).toMatchObject({
      number: 1,
      head: 'theirs',
      automationPaths: ['.github/actions/a/action.yml', '.github/workflows/ci.yml', '.github/workflows/new.yml'],
      filesTruncated: false
    });
  });

  it('merges it only with a card that named them all', async () => {
    const card = await cardFor(pullWith({ '.github/workflows/ci.yml': 'on: schedule\n', '.github/workflows/new.yml': 'on: push\n' }));
    const { automationPaths, filesTruncated, ...silent } = card;
    for (const request of [silent, { ...silent, automationPaths: ['.github/workflows/ci.yml'] }, { ...silent, automationPaths: 'all' as any }]) {
      expect(await refusalOf(engine.approve(request))).toMatchObject({ problem: 'conflict', message: expect.stringContaining('.github/workflows/new.yml') });
    }
    expect(repo.pulls[0]).toMatchObject({ draft: true, merged: false });
    await engine.approve({ ...silent, automationPaths, filesTruncated });
    expect(repo.text('main', '.github/workflows/new.yml')).toBe('on: push\n');
    expect(repo.text('main', '.github/workflows/later.yml')).toBe('on: push\n');
    // Pressed a second time: it is merged, whatever that card named.
    expect(await engine.approve(silent)).toMatchObject({ number: 1 });
  });

  it('finds them past the first page, and says when there are more files than it lists', async () => {
    const many = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`f/${i}`, String(i)]));
    const number = pullWith({ ...many(250), '.github/workflows/new.yml': 'on: push\n' });
    expect(await engine.pull({ repo: 'octo/app', number })).toMatchObject({ automationPaths: ['.github/workflows/new.yml'], filesTruncated: false });

    repo.pushFrom('theirs', many(1_100));
    repo.pushFrom('theirs', { '.github/workflows/new.yml': null });
    repo.pushFrom('theirs', { '.github/workflows/past-the-end.yml': 'on: push\n' });
    const card = await cardFor(number);
    expect(card).toMatchObject({ automationPaths: [], filesTruncated: true });
    expect(await refusalOf(engine.approve({ ...card, filesTruncated: undefined }))).toMatchObject({ problem: 'conflict' });
    expect(await engine.approve(card)).toMatchObject({ number: 1, kind: 'merge_pull' });
  });

  it('still reads a pull request whose files GitHub cannot list, and says so', async () => {
    const number = pullWith({ 'src/a.ts': 'x' });
    github.onRequest = (r) => (r.path.endsWith('/files') ? reply(500, {}) : undefined);
    const card = await cardFor(number);
    expect(card).toMatchObject({ title: 'Small fix', automationPaths: [], filesTruncated: true });
    expect(await refusalOf(engine.approve({ ...card, filesTruncated: false }))).toMatchObject({ problem: 'unavailable' });
    expect(repo.pulls[0].merged).toBe(false);
  });
});

describe('where a work branch started', () => {
  const commit = (over: Partial<Parameters<GithubEngine['commit']>[0]> = {}) =>
    // A new engine each time, as every step of a chat turn has.
    connect().commit({ repo: 'octo/app', branch: 'fix', message: 'm', files: [write('x', String(Math.random()))], ...over });
  const open = (over: Partial<Parameters<GithubEngine['openPull']>[0]> = {}) => connect().openPull({ repo: 'octo/app', branch: 'fix', title: 'Fix', body: '', ...over });
  const notes = () => rows.get('c1').metadata.github.branchStarts;

  beforeEach(() => {
    allow(repo);
    for (const branch of ['develop', 'release']) repo.refs.set(branch, repo.refs.get('main') as string);
    repo.pushFrom('develop', { 'unreleased.txt': 'not yet' });
  });

  it('is said again with every later commit, and the pull request goes back there', async () => {
    expect(await commit({ baseBranch: 'develop' })).toMatchObject({ branchCreated: true, baseBranch: 'develop' });
    expect(notes()).toEqual([{ repoId: repo.id, branch: 'dreamstream/fix', from: 'develop' }]);
    expect(await commit()).toMatchObject({ branchCreated: false, baseBranch: 'develop' });
    expect(await open()).toMatchObject({ base: 'develop' });
    expect(repo.pullChanges(repo.pulls[0]).map((f) => f.filename)).toEqual(['x']);
  });

  it('is noted before the branch is made, so a commit whose answer got lost still leads back there', async () => {
    let atCreation: unknown;
    const make = repo.refs.set.bind(repo.refs);
    repo.refs.set = (name: string, sha: string) => {
      if (name === 'dreamstream/fix') atCreation ??= structuredClone(notes());
      return make(name, sha);
    };
    await commit({ baseBranch: 'develop' });
    repo.refs.set = make;
    expect(atCreation).toEqual([{ repoId: repo.id, branch: 'dreamstream/fix', from: 'develop' }]);
  });

  it('is that of the commit that made the branch, however many ask for it at once', async () => {
    for (const [first, second] of [['develop', undefined], [undefined, 'develop'], ['develop', 'release'], ['release', 'develop'], ['develop', 'develop']]) {
      repo.refs.delete('dreamstream/fix');
      repo.pulls.length = 0;
      const done = await Promise.all([commit({ baseBranch: first }), commit({ baseBranch: second })]);
      expect(done.map((c) => c.branchCreated)).toEqual([true, false]);
      expect((await commit()).baseBranch, `${first} and ${second}`).toBe(first);
      expect((await open()).base).toBe(first ?? 'main');
    }
  });

  it('is put back as it was when somebody else makes the branch first', async () => {
    const make = repo.refs.set.bind(repo.refs);
    let theirs = false;
    // Between the look and the creation, from main.
    const writeCommit = repo.commits.set.bind(repo.commits);
    repo.commits.set = (sha, value) => {
      if (!theirs) {
        theirs = true;
        make('dreamstream/fix', repo.refs.get('main') as string);
      }
      return writeCommit(sha, value);
    };
    expect(await commit({ baseBranch: 'develop' })).toMatchObject({ branchCreated: false });
    repo.commits.set = writeCommit;
    expect(theirs).toBe(true);
    expect(notes()).toBeUndefined();
    expect((await open()).base).toBe('main');
  });

  it('stops the commit when the note of an older branch of that name cannot be replaced', async () => {
    await commit({ baseBranch: 'develop' });
    repo.refs.delete('dreamstream/fix');
    for (const baseBranch of [undefined, 'release']) {
      vi.mocked(changeConnectionMetadata).mockRejectedValueOnce(new Error('storage is busy'));
      expect(await refusalOf(commit({ baseBranch }))).toMatchObject({ problem: 'unavailable', message: expect.stringMatching(/nothing was committed/) });
      expect(repo.refs.has('dreamstream/fix')).toBe(false);
    }
    await commit();
    expect(notes()).toBeUndefined();
    expect((await open()).base).toBe('main');
  });

  it('gives way to a base that is named', async () => {
    await commit({ baseBranch: 'develop' });
    expect((await commit({ baseBranch: 'release' })).baseBranch).toBe('release');
    expect((await open({ baseBranch: 'release' })).base).toBe('release');
    expect(notes()).toEqual([{ repoId: repo.id, branch: 'dreamstream/fix', from: 'develop' }]);
  });

  it('leaves an open pull request where the person sent it, also when that branch is gone', async () => {
    await commit({ baseBranch: 'develop' });
    await open();
    repo.pulls[0].base = 'release';
    expect(await open({ title: 'Again' })).toMatchObject({ number: 1, base: 'release', title: 'Again' });
    repo.refs.delete('develop');
    expect(await open({ title: 'Once more' })).toMatchObject({ number: 1, base: 'release' });
  });

  it('is named when that branch is gone, and no pull request goes anywhere else by itself', async () => {
    await commit({ baseBranch: 'develop' });
    repo.refs.delete('develop');
    expect(await refusalOf(open())).toMatchObject({
      problem: 'not_found',
      message: expect.stringMatching(/dreamstream\/fix started from develop, and there is no branch develop in octo\/app any more\. Name the branch/)
    });
    expect(repo.pulls).toEqual([]);
    expect((await open({ baseBranch: 'main' })).base).toBe('main');
  });

  it('is not claimed for a branch that was there before and has no note', async () => {
    repo.refs.set('dreamstream/fix', repo.refs.get('develop') as string);
    expect(await commit()).not.toHaveProperty('baseBranch');
    expect((await commit({ baseBranch: 'develop' })).baseBranch).toBe('develop');
    expect(notes()).toBeUndefined();
  });

  it('needs no note for the default branch, and a new branch of an old name starts afresh', async () => {
    expect((await commit()).baseBranch).toBe('main');
    expect(changeConnectionMetadata).not.toHaveBeenCalled();
    await commit({ branch: 'other', baseBranch: 'develop' });
    repo.refs.delete('dreamstream/other');
    expect(await commit({ branch: 'other' })).toMatchObject({ branchCreated: true, baseBranch: 'main' });
    expect(notes()).toBeUndefined();
    expect((await open({ branch: 'other' })).base).toBe('main');
  });

  it('is kept as well when the branch comes from a card with workflow files', async () => {
    const { request } = await refusalOf(commit({ baseBranch: 'develop', files: [write('.github/workflows/x.yml', 'on: push\n')] }));
    expect(notes()).toBeUndefined();
    await engine.approve(request);
    expect((await commit()).baseBranch).toBe('develop');
  });

  it('is left out when it could not be stored, and the commit is not', async () => {
    vi.mocked(changeConnectionMetadata).mockRejectedValueOnce(new Error('storage is busy'));
    const done = await commit({ baseBranch: 'develop' });
    expect(done).toMatchObject({ branchCreated: true, baseBranch: 'develop', sha: repo.refs.get('dreamstream/fix') });
    expect(await commit()).not.toHaveProperty('baseBranch');
  });

  it('is forgotten with the repository, and opens nothing by itself', async () => {
    await commit({ baseBranch: 'develop' });
    rows.get('c1').metadata.github.workspaces = [];
    expect(await refusalOf(commit())).toBeInstanceOf(GithubNeedsApprovalError);
    await engine.revokeWorkspace(repo.id);
    expect(rows.get('c1').metadata.github).toEqual({ workspaces: [] });
  });
});

describe('what a button does', () => {
  it('creates a repository with a first commit and lets the agent use its default branch', async () => {
    const done = await engine.approve({ kind: 'create_repo', name: 'new-app', description: 'A\nnew app', private: true });
    expect(done).toEqual({ kind: 'create_repo', repo: 'octo/new-app', htmlUrl: 'https://github.com/octo/new-app', branch: 'main' });
    expect(github.seen.find((r) => r.path === '/user/repos')?.body).toEqual({ name: 'new-app', description: 'A new app', private: true, auto_init: true });
    expect(await engine.workspaces()).toEqual([{ repoId: github.repos[1].id, repo: 'octo/new-app', createdHere: true, grantedAt: '2026-12-30T10:00:00.000Z' }]);
    expect(rows.get('c1').metadata.kept).toBe('yes');
    expect((await engine.commit({ repo: 'octo/new-app', message: 'm', files: [write('x', 'x')] })).branch).toBe('main');
    expect(await refusalOf(engine.approve({ kind: 'create_repo', name: 'new-app', private: true }))).toMatchObject({ problem: 'conflict' });
  });

  it('creates it in an organisation when one is named, and in the account when that is the owner', async () => {
    await engine.approve({ kind: 'create_repo', name: 'one', owner: 'acme', private: false });
    await engine.approve({ kind: 'create_repo', name: 'two', owner: 'Octo', private: false });
    expect(github.writes().map((r) => r.path)).toEqual(['/orgs/acme/repos', '/user/repos']);
  });

  it('keeps the note about a new repository through a storage fault', async () => {
    vi.mocked(changeConnectionMetadata).mockRejectedValueOnce(new Error('storage is busy'));
    await engine.approve({ kind: 'create_repo', name: 'new-app', private: true });
    expect(await engine.workspaces()).toHaveLength(1);
  });

  it('allows a repository and takes it back', async () => {
    await engine.approve({ kind: 'allow_repo', repo: 'octo/app' });
    expect(await engine.workspaces()).toEqual([{ repoId: repo.id, repo: 'octo/app', createdHere: false, grantedAt: '2026-12-30T10:00:00.000Z' }]);
    expect(await engine.revokeWorkspace(repo.id)).toEqual([]);
    expect(rows.get('c1').metadata).toEqual({ kept: 'yes', github: { workspaces: [] } });
  });

  it('keeps both of two repositories allowed at the same moment', async () => {
    github.addRepo('b');
    await Promise.all([engine.approve({ kind: 'allow_repo', repo: 'octo/app' }), connect().approve({ kind: 'allow_repo', repo: 'octo/b' })]);
    expect((await engine.workspaces()).map((w) => w.repo).sort()).toEqual(['octo/app', 'octo/b']);
  });

  it('does not allow a repository the account cannot push to', async () => {
    repo.push = false;
    expect(await refusalOf(engine.approve({ kind: 'allow_repo', repo: 'octo/app' }))).toMatchObject({ problem: 'forbidden' });
    expect(await engine.workspaces()).toEqual([]);
  });

  it('opens an issue', async () => {
    const done = await engine.approve({ kind: 'create_issue', repo: 'octo/app', title: 'It breaks', body: 'Here' });
    expect(done).toMatchObject({ number: 100, htmlUrl: 'https://github.com/octo/app/issues/100' });
    expect(repo.issues[0]).toMatchObject({ title: 'It breaks', body: 'Here' });
  });

  it.each([
    [undefined],
    [{ kind: 'connect' }],
    [{ kind: 'delete_repo', repo: 'octo/app' }],
    [{ kind: 'allow_repo', repo: '../../user' }],
    [{ kind: 'allow_repo', repo: { full: 'octo/app' } }],
    [{ kind: 'create_repo', name: 'a b', private: true }],
    [{ kind: 'create_repo', name: 'x', private: 'yes' }],
    [{ kind: 'create_repo', name: 'x', owner: '../user', private: true }],
    [{ kind: 'merge_pull', repo: 'octo/app', number: '1/../../x', headSha: 'a'.repeat(40), baseBranch: 'main' }],
    [{ kind: 'merge_pull', repo: 'octo/app', number: 1, headSha: 'main', baseBranch: 'main' }],
    [{ kind: 'create_issue', repo: 'octo/app', title: '', body: '' }],
    [{ kind: 'commit_automation', repo: 'octo/app', branch: 'dreamstream/x', message: 'm', files: [{ path: './.github/workflows/x.yml', content: 'x' }] }],
    [{ kind: 'commit_automation', repo: 'octo/app', branch: 'dreamstream/x', message: 'm', files: [{ path: 'x', content: 3 }] }],
    [{ kind: 'commit_automation', repo: 'octo/app', branch: 'dreamstream/x', message: 'm', files: [null] }]
  ])('refuses %j before anything is sent', async (request) => {
    expect(await refusalOf(engine.approve(request as any))).toMatchObject({ problem: 'invalid' });
    expect(github.writes()).toEqual([]);
  });
});

describe('reading', () => {
  it('lists files, and says when there are more', async () => {
    const tree = await engine.tree({ repo: 'octo/app' });
    expect(tree).toMatchObject({ repo: 'octo/app', ref: 'main', commitSha: repo.refs.get('main'), truncated: false });
    expect(tree.files).toContainEqual({ path: 'src/a.ts', size: 26 });
    expect((await engine.tree({ repo: 'octo/app', path: 'src/' })).files.map((f) => f.path)).toEqual(['src/a.ts']);
    repo.treesTruncated = true;
    expect((await engine.tree({ repo: 'octo/app' })).truncated).toBe(true);
    expect(await refusalOf(engine.tree({ repo: 'octo/app', path: 'nope' }))).toMatchObject({ problem: 'not_found' });
    expect(await refusalOf(engine.tree({ repo: 'octo/app', ref: 'nope' }))).toMatchObject({ problem: 'not_found', message: expect.stringContaining('nope') });
  });

  it('reads files and ranges of lines, and names why one cannot be read', async () => {
    repo.pushFrom('main', {
      'lines.txt': 'one\ntwo\nthree\n',
      'bin.dat': Buffer.from([1, 0, 2]),
      'latin.txt': Buffer.from([0xe9, 0x20]),
      'big.txt': 'x'.repeat(1_000_001),
      link: { mode: '120000', content: 'lines.txt' }
    });
    const files = await engine.read({
      repo: 'octo/app',
      files: [
        { path: 'lines.txt' },
        { path: 'lines.txt', startLine: 2, endLine: 2 },
        { path: 'lines.txt', startLine: 3, endLine: 99 },
        { path: 'bin.dat' },
        { path: 'latin.txt' },
        { path: 'big.txt' },
        { path: 'link' },
        { path: 'src' },
        { path: '../x' }
      ]
    });
    expect(files.slice(0, 3)).toEqual([
      { path: 'lines.txt', ok: true, text: 'one\ntwo\nthree\n', size: 14, startLine: 1, endLine: 3, totalLines: 3 },
      { path: 'lines.txt', ok: true, text: 'two', size: 14, startLine: 2, endLine: 2, totalLines: 3 },
      { path: 'lines.txt', ok: true, text: 'three', size: 14, startLine: 3, endLine: 3, totalLines: 3 }
    ]);
    expect(files.slice(3).map((f) => (f as any).reason)).toEqual(['binary', 'binary', 'too_large', 'not_a_file', 'not_a_file', 'not_found']);
  });

  it('keeps a code search inside the repository it was asked about', async () => {
    const other = github.addRepo('secret', { 'k.txt': 'needle' });
    repo.pushFrom('main', { 'n.txt': 'a needle here' });
    const found = await engine.search({ repo: 'octo/app', query: `needle repo:${other.full} org:octo` });
    expect(found.map((f) => f.path)).toEqual(['n.txt']);
    expect(github.seen.at(-1)?.query.get('q')).toBe('needle repo:octo/app');
  });

  it('asks GitHub to look in a fork, which it leaves out otherwise', async () => {
    const fork = github.addRepo('fork', { 'n.txt': 'a needle here' });
    Object.assign(fork, { fork: true, moreStarsThanParent: true });
    expect((await engine.repo('octo/fork')).fork).toBe(true);
    expect((await engine.repo('octo/app')).fork).toBe(false);
    expect((await engine.search({ repo: 'octo/fork', query: 'needle fork:only' })).map((f) => f.path)).toEqual(['n.txt']);
    expect(github.seen.at(-1)?.query.get('q')).toBe('needle repo:octo/fork fork:true');
    fork.moreStarsThanParent = false;
    expect(await engine.search({ repo: 'octo/fork', query: 'needle' })).toEqual([]);
  });

  it('shows what is going on, without the run branches', async () => {
    allow(repo);
    await engine.startRun({ repo: 'octo/app', commands: ['true'] });
    repo.issues.push({ number: 7, title: 'Bug', body: '' });
    const activity = await engine.activity({ repo: 'octo/app' });
    expect(activity.branches).toEqual(['main']);
    expect(activity.issues).toEqual([{ number: 7, title: 'Bug', author: 'octo' }]);
    expect(activity.runs).toEqual([]);
  });

  it('finds repositories by words, and somebody else’s public one by its full name', async () => {
    github.addRepo('tools', { x: 'x' }, 'acme');
    expect((await engine.listRepos({ query: 'TOOLS test' })).map((r) => r.repo)).toEqual(['acme/tools']);
    expect(await engine.listRepos({ query: 'nothing/here' })).toEqual([]);
  });

  it('leaves out only what it cannot read in a list', async () => {
    github.addRepo('b', { x: 'x' }, 'mona_corp');
    github.onRequest = (r) => {
      if (r.path === '/user/repos') return reply(200, [null, { id: 1, full_name: 'no name' }, { full_name: 'octo/no-id' }, ...github.repos.map((x) => x.json())]);
      if (r.path.endsWith('/pulls')) return reply(200, [null, { number: 3, title: 'Mine', head: null, user: null }]);
      if (r.path.endsWith('/actions/runs')) return reply(200, { workflow_runs: [null, { id: 5, name: 'CI', head_branch: null }] });
    };
    expect((await engine.listRepos()).map((r) => r.repo)).toEqual(['octo/app', 'mona_corp/b']);
    const activity = await engine.activity({ repo: 'octo/app' });
    expect(activity.pulls).toEqual([{ number: 3, title: 'Mine', draft: false, head: '', author: '' }]);
    expect(activity.runs.map((r) => r.name)).toEqual(['CI']);
  });
});

describe('the token and refusals', () => {
  it('goes to api.github.com only and never into a message', async () => {
    const answers: [Response | Error, string][] = [
      [reply(403, { message: `Resource not accessible by personal access token ${TOKEN}` }, { 'x-accepted-github-permissions': 'contents=write' }), 'forbidden'],
      [reply(403, { message: 'Although you appear to have the correct authorization credentials, the `acme` organization has enabled OAuth App access restrictions' }), 'forbidden'],
      [reply(422, { message: 'Validation Failed', errors: [{ message: `bad ${TOKEN}` }] }), 'invalid'],
      [reply(500, { message: TOKEN }), 'unavailable'],
      [new Response(`<html>${TOKEN}</html>`, { status: 502 }), 'unavailable'],
      [new TypeError(`Invalid header Bearer ${TOKEN}`), 'unavailable'],
      [reply(302, {}, { location: 'https://evil.example/x' }), 'unavailable']
    ];
    for (const [answer, problem] of answers) {
      github.onRequest = () => {
        if (answer instanceof Error) throw answer;
        return answer.clone();
      };
      const err = await refusalOf(connect().repo('octo/app'));
      expect(err).toMatchObject({ problem });
      expect(`${err.message} ${JSON.stringify(err)} ${err.stack}`).not.toContain(TOKEN);
    }
    for (const request of github.seen) {
      expect(new URL(request.url).origin).toBe('https://api.github.com');
      expect(request.headers).toMatchObject({ 'user-agent': 'DreamStream', 'x-github-api-version': '2022-11-28', accept: expect.stringContaining('application/vnd.github') });
    }
  });

  it('names the permission a token lacks', async () => {
    github.onRequest = () => reply(403, { message: 'Resource not accessible by personal access token' }, { 'x-accepted-github-permissions': 'contents=write' });
    expect((await refusalOf(engine.repo('octo/app'))).message).toContain('contents=write');
  });

  it.each([
    [403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(NOW / 1000 + 120) }, 'API rate limit exceeded', 120],
    [429, { 'retry-after': '30' }, 'slow down', 30],
    [403, {}, 'You have exceeded a secondary rate limit.', 60]
  ])('says how long to wait on a %i rate limit', async (status, headers, message, seconds) => {
    github.onRequest = () => reply(status, { message }, headers as Record<string, string>);
    expect(await refusalOf(engine.repo('octo/app'))).toMatchObject({ problem: 'rate_limited', retryAfterSeconds: seconds });
    expect(github.seen).toHaveLength(1);
  });

  it('retries a read once after a fault, and a write never', async () => {
    allow(repo);
    let faults = 1;
    github.onRequest = () => {
      if (faults-- > 0) throw new TypeError('fetch failed');
    };
    expect((await engine.repo('octo/app')).repo).toBe('octo/app');
    github.onRequest = (request) => (request.method === 'POST' ? reply(503, {}) : undefined);
    await refusalOf(engine.commit({ repo: 'octo/app', message: 'm', files: [write('x', 'x')] }));
    expect(github.writes()).toHaveLength(1);
  });

  it('uses a token that was refreshed meanwhile, and says so when there is no better one', async () => {
    let token = 'gho_old00000000000000000000000000000';
    const fresh = connect({ getAccessToken: async () => token });
    github.onRequest = () => {
      token = TOKEN;
    };
    expect((await fresh.repo('octo/app')).repo).toBe('octo/app');

    github.tokens.clear();
    expect(await refusalOf(connect().repo('octo/app'))).toBeInstanceOf(ConnectorAuthError);
  });

  it('refuses a stored token that could not be a header, without quoting it', async () => {
    const err = await refusalOf(connect({ getAccessToken: async () => 'gho_bad\ntoken-with-a-line-break' }).repo('octo/app'));
    expect(err).toBeInstanceOf(ConnectorAuthError);
    expect(err.message).not.toContain('gho_bad');
    expect(github.seen).toEqual([]);
  });

  it('stops at once when the turn is stopped', async () => {
    const stop = new AbortController();
    stop.abort();
    expect(await refusalOf(connect({ signal: stop.signal }).repo('octo/app'))).toMatchObject({ name: 'AbortError' });
    expect(github.seen).toEqual([]);
  });

  it('follows a renamed repository on api.github.com', async () => {
    github.onRequest = (request) => (request.path === '/repos/octo/old' ? reply(301, {}, { location: 'https://api.github.com/repos/octo/app' }) : undefined);
    expect((await engine.repo('octo/old')).repo).toBe('octo/app');
  });
});
