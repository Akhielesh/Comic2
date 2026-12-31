// @vitest-environment node
// The repository tools over the real engine and an in-memory GitHub (connectors/github/github.fake.ts): one piece of
// work from the first look to the draft pull request, with the person pressing the buttons in between.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => new Map<string, any>());
// Put together here, so that no token-shaped text is in this repository.
const TOKEN = vi.hoisted(() => ['gho', 'test'.repeat(8)].join('_'));
vi.mock('../../connectors/index.js', () => ({ connectorRegistry: { get: () => ({ metadata: { id: 'github' } }) } }));
vi.mock('../../connectors/credentials.js', () => ({ getValidAccessToken: async () => TOKEN, markReconnectIfAuth: async () => undefined }));
vi.mock('../../connectors/store.js', () => ({
  listConnections: async () => [structuredClone(rows.get('c1'))],
  getConnection: async (id: string) => structuredClone(rows.get(id) ?? null),
  changeConnectionMetadata: async (id: string, change: (current: any) => unknown) => {
    rows.get(id).metadata = structuredClone(change(rows.get(id).metadata));
  },
  toConnectionRef: (r: any) => ({ id: r.id, userId: r.user_id, connectorId: r.connector_id, accountIdentifier: r.account_identifier, grantedScopes: [], metadata: r.metadata })
}));

import type { GithubActionRequest } from '../../../../shared/github.js';
import { createGithubEngine } from '../../connectors/github/engine.js';
import { FakeGithub } from '../../connectors/github/github.fake.js';
import { OUTPUT_ENDS, OUTPUT_STARTS } from '../../connectors/github/workflowFile.js';
import { GITHUB_TOOL_FACTORIES } from './github.js';

let github: FakeGithub;
const run = (name: string, args: Record<string, unknown>) => GITHUB_TOOL_FACTORIES[name]({ userId: 'u1' }).execute(args);

/** The person presses the button on a card: their own request to the server, never a tool's. */
const press = (out: { artifacts?: { data: unknown }[] }) => {
  const { request } = out.artifacts![0].data as { request: Exclude<GithubActionRequest, { kind: 'connect' }> };
  return createGithubEngine({
    connection: { id: 'c1', userId: 'u1', connectorId: 'github', accountIdentifier: 'octo', grantedScopes: [], metadata: {} },
    getAccessToken: async () => TOKEN
  }).approve(request);
};

beforeEach(() => {
  rows.set('c1', { id: 'c1', user_id: 'u1', connector_id: 'github', status: 'connected', account_identifier: 'octo', metadata: {} });
  github = new FakeGithub({ token: TOKEN });
  vi.stubGlobal('fetch', github.fetch);
});
afterEach(() => vi.unstubAllGlobals());

describe('from the first look to a draft pull request', () => {
  it('asks once, commits to its own branch, runs it and proposes it; main is never touched', async () => {
    const repo = github.addRepo('shop', { 'src/total.js': 'export const total = (a, b) => a - b;\n', 'package.json': '{}' });
    const main = repo.refs.get('main');

    expect((await run('repo_browse', { repo: 'shop' })).content).toMatch(/src\/: total\.js/);
    expect((await run('repo_read', { repo: 'octo/shop', files: [{ path: 'src/total.js' }] })).content).toContain('1| export const total = (a, b) => a - b;');

    const change = { repo: 'octo/shop', branch: 'fix total', message: 'Add instead of subtracting', files: [{ path: 'src/total.js', edits: [{ find: 'a - b', replace: 'a + b' }] }] };
    const asked = await run('repo_write', change);
    expect(asked.artifacts?.[0].data).toMatchObject({ request: { kind: 'allow_repo', repo: 'octo/shop' } });
    expect(github.writes()).toEqual([]);
    await press(asked);

    const done = await run('repo_write', change);
    expect(done.content).toMatch(/Committed 1 file to dreamstream\/fix-total \(new, from main\)/);
    expect((await run('repo_read', { repo: 'octo/shop', ref: 'dreamstream/fix-total', files: [{ path: 'src/total.js' }] })).content).toContain('a + b');
    // Edits are exact: the same one again finds nothing, and says so instead of committing.
    expect((await run('repo_write', change)).content).toMatch(/Correct the arguments|Read it again/);

    github.onRequest = (request) => {
      const branch = request.path.endsWith('/actions/runs') ? request.query.get('branch') : null;
      if (branch?.startsWith('dreamstream-run/')) {
        github.setRun(repo, branch, {
          status: 'completed',
          conclusion: 'success',
          steps: [{ name: 'Run the commands', status: 'completed', conclusion: 'success' }],
          log: [OUTPUT_STARTS, '$ npm test', '3 passed', OUTPUT_ENDS].map((l) => `2026-12-30T10:00:06.0000000Z ${l}`).join('\n')
        });
      }
    };
    const ran = await run('repo_run', { repo: 'octo/shop', branch: 'dreamstream/fix-total', commands: ['npm test'] });
    expect(ran.content).toMatch(/: passed\./);
    expect(ran.content).toContain('3 passed');
    github.onRequest = null;

    const shipped = await run('repo_ship', { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/fix-total', title: 'Fix the total', body: 'It subtracted.' });
    expect(shipped.content).toMatch(/Draft pull request #\d+ of octo\/shop is open: Fix the total \(dreamstream\/fix-total into main\)/);
    expect(repo.refs.get('main')).toBe(main);
    expect([...repo.refs.keys()].filter((ref) => ref.startsWith('dreamstream-run/'))).toEqual([]);

    const merge = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: repo.pulls[0].number });
    expect(merge.artifacts?.[0].data).toMatchObject({ request: { kind: 'merge_pull', baseBranch: 'main' } });
    expect(merge.content).not.toMatch(/runs by itself|could be listed/);
    expect(repo.pulls[0].merged).toBe(false);
  });

  it('a new repository exists only after the button, and then takes commits on its default branch', async () => {
    const asked = await run('repo_create', { name: 'habit tracker', description: 'Habits' });
    expect(github.writes()).toEqual([]);
    await press(asked);
    const files = [
      { path: 'package.json', content: '{"scripts":{"test":"node --test"}}\n' },
      { path: '.devcontainer/devcontainer.json', content: '{"image":"mcr.microsoft.com/devcontainers/javascript-node:22"}\n' }
    ];
    const done = await run('repo_write', { repo: 'octo/habit-tracker', message: 'Start', files });
    expect(done.content).toMatch(/Committed 2 files to main in octo\/habit-tracker/);
    // A workflow file waits for the person even here.
    const workflow = await run('repo_write', { repo: 'octo/habit-tracker', message: 'CI', files: [{ path: '.github/workflows/ci.yml', content: 'on: push\n' }] });
    expect(workflow.artifacts?.[0].data).toMatchObject({ request: { kind: 'commit_automation', files: [{ path: '.github/workflows/ci.yml', content: 'on: push\n' }] } });
    expect((await run('repo_browse', { repo: 'octo/habit-tracker' })).content).not.toMatch(/ci\.yml/);
  });

  it('an empty repository gets its first commit from the button, and takes work after it', async () => {
    const repo = github.addRepo('bare', {});
    expect((await run('repo_browse', { repo: 'octo/bare' })).content).toMatch(/call repo_write with only `repo`/);
    const asked = await run('repo_write', { repo: 'octo/bare' });
    expect(asked.artifacts?.[0].data).toMatchObject({ request: { kind: 'allow_repo', repo: 'octo/bare', empty: true } });
    expect(github.writes()).toEqual([]);
    await press(asked);
    const done = await run('repo_write', { repo: 'octo/bare', branch: 'start', message: 'Start', files: [{ path: 'index.js', content: 'export {};\n' }] });
    expect(done.content).toMatch(/Committed 1 file to dreamstream\/start \(new, from main\)/);
    expect(repo.refs.has('dreamstream/start')).toBe(true);
  });

  it('a merge names the files GitHub runs by itself, on the card and to the model', async () => {
    const repo = github.addRepo('shop', { 'README.md': '# shop\n' });
    await press(await run('repo_write', { repo: 'octo/shop' }));
    await run('repo_write', { repo: 'octo/shop', branch: 'x', message: 'Say more', files: [{ path: 'README.md', content: '# The shop\n' }] });
    await run('repo_ship', { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/x', title: 'Say more' });
    // A teammate adds the workflow to the same branch.
    repo.pushFrom('dreamstream/x', { '.github/workflows/ci.yml': 'on: push\n' });
    const merge = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: repo.pulls[0].number });
    expect(merge.artifacts?.[0].data).toMatchObject({ request: { kind: 'merge_pull', automationPaths: ['.github/workflows/ci.yml'] } });
    expect(merge.content).toContain('.github/workflows/ci.yml');
  });

  it('work that starts from another branch is proposed to that branch', async () => {
    const repo = github.addRepo('shop', { 'README.md': '# shop\n' });
    repo.refs.set('develop', repo.refs.get('main')!);
    await press(await run('repo_write', { repo: 'octo/shop' }));
    const done = await run('repo_write', { repo: 'octo/shop', branch: 'docs', baseBranch: 'develop', message: 'Say more', files: [{ path: 'README.md', content: '# The shop\n' }] });
    const base = done.content.match(/open its pull request with baseBranch "([^"]+)"/)?.[1];
    expect(base).toBe('develop');
    const shipped = await run('repo_ship', { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/docs', baseBranch: base, title: 'Say more' });
    expect(shipped.content).toContain('(dreamstream/docs into develop)');
  });

  it('and still is when no later step names that branch: the card, the words and the pull request agree', async () => {
    const repo = github.addRepo('shop', { 'README.md': '# shop\n' });
    repo.refs.set('develop', repo.refs.get('main')!);
    repo.pushFrom('develop', { 'unreleased.md': 'Not yet\n' });
    await press(await run('repo_write', { repo: 'octo/shop' }));
    const write = (content: string, more = {}) => run('repo_write', { repo: 'octo/shop', branch: 'docs', message: 'Say more', files: [{ path: 'README.md', content }], ...more });
    await write('# The shop\n', { baseBranch: 'develop' });
    const second = await write('# Our shop\n');
    expect(second.artifacts?.[0].data).toMatchObject({ branch: 'dreamstream/docs', baseBranch: 'develop' });
    expect(second.content).toContain('This work belongs to develop');
    const ship = () => run('repo_ship', { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/docs', title: 'Say more' });
    expect((await ship()).content).toContain('(dreamstream/docs into develop)');
    expect(repo.pullChanges(repo.pulls[0]).map((f) => f.filename)).toEqual(['README.md']);

    repo.pulls = [];
    repo.refs.delete('develop');
    const refused = await ship();
    expect(refused.content).toMatch(/started from develop, and there is no branch develop/);
    expect(refused.artifacts).toBeUndefined();
    expect(repo.pulls).toEqual([]);
  });
});

describe('a turn the person stops while a run is going', () => {
  it('the run is cancelled, its branch goes, and its card was already on screen', async () => {
    const repo = github.addRepo('shop', { 'package.json': '{}' });
    await press(await run('repo_write', { repo: 'octo/shop' }));
    const stop = new AbortController();
    const cards: any[] = [];
    let runBranch = '';
    github.onRequest = (request) => {
      const branch = request.path.endsWith('/actions/runs') ? request.query.get('branch') : null;
      if (!branch?.startsWith('dreamstream-run/') || runBranch) return;
      runBranch = branch;
      github.setRun(repo, branch, { status: 'in_progress' });
    };
    const work = GITHUB_TOOL_FACTORIES.repo_run({ userId: 'u1' }).execute({ repo: 'octo/shop', commands: ['npm test'] }, stop.signal, {
      announce: (card) => void cards.push(card),
      stop: stop.signal
    });
    work.catch(() => undefined);
    await vi.waitFor(() => expect(runBranch).not.toBe(''), { timeout: 5_000 });
    expect(cards).toEqual([{ type: 'github_run', data: expect.objectContaining({ repo: 'octo/shop', branch: 'main', commands: ['npm test'], status: 'queued' }) }]);
    stop.abort();
    await vi.waitFor(() => {
      expect(github.seen.some((r) => r.method === 'POST' && /\/actions\/runs\/\d+\/cancel$/.test(r.path))).toBe(true);
      expect([...repo.refs.keys()].filter((ref) => ref.startsWith('dreamstream-run/'))).toEqual([]);
    });
  });
});
