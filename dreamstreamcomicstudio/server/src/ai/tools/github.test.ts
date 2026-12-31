// @vitest-environment node
// The six repository tools against a fake engine: what the model is told, which card the person gets, and that a tool
// never presses a card's button itself.
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ engine: null as any, made: [] as any[], connection: null as any, others: [] as any[], lookupFails: false }));

vi.mock('../../connectors/index.js', () => ({ connectorRegistry: { get: (id: string) => (id === 'github' ? { metadata: { id } } : null) } }));
vi.mock('../../connectors/store.js', () => ({
  listConnections: async () => {
    if (h.lookupFails) throw new Error('db down');
    return [...h.others, ...(h.connection ? [h.connection] : [])];
  },
  toConnectionRef: (r: any) => ({ id: r.id, userId: r.user_id, connectorId: r.connector_id, accountIdentifier: r.account_identifier, grantedScopes: [], metadata: r.metadata })
}));
vi.mock('../../connectors/credentials.js', () => ({ getValidAccessToken: vi.fn(async () => 'token-of-the-test'), markReconnectIfAuth: vi.fn(async () => undefined) }));
vi.mock('../../connectors/github/engine.js', () => ({
  createGithubEngine: (input: any) => {
    h.made.push(input);
    return h.engine;
  }
}));

import { GithubError, GithubNeedsApprovalError, type GithubEngine, type GithubPullDetail, type GithubRepo } from '../../connectors/github/contract.js';
import { markReconnectIfAuth } from '../../connectors/credentials.js';
import { runWorkflow } from '../../connectors/github/workflowFile.js';
import { ConnectorAuthError } from '../../connectors/types.js';
import { RUN_LANGUAGES, RUN_SERVICES, type GithubRunArtifact } from '../../../../shared/github.js';
import { REFRESHABLE_TOOLS } from '../../../../apiTypes.js';
import { CHAT_TOOL_OUTPUT_MAX } from './capToolOutput.js';
import { GITHUB_TOOL_FACTORIES, REPO_RUN_WAIT_MS, REPO_TOOL_NAMES, fairShares, formatFiles, formatTree } from './github.js';
import { pickGithubConnection } from './connectorAccess.js';
import { toolDeadlineMs } from './toolDeadline.js';
import type { ToolTurn } from './types.js';

const REPO: GithubRepo = {
  id: 7,
  repo: 'octo/shop',
  description: 'A small shop',
  private: true,
  defaultBranch: 'main',
  language: 'TypeScript',
  updatedAt: '2026-12-01T10:00:00Z',
  archived: false,
  canPush: true,
  fork: false
};
const GRANT = { repoId: 7, repo: 'octo/shop', createdHere: false, grantedAt: '2026-12-01T10:00:00Z' };
const PULL: GithubPullDetail = {
  number: 12,
  title: 'Fix the total',
  body: 'Rounds once.',
  draft: true,
  state: 'open',
  head: 'dreamstream/fix-total',
  headSha: 'a'.repeat(40),
  base: 'main',
  author: 'octo',
  mergeable: true,
  automationPaths: [],
  filesTruncated: false
};
const RUN: GithubRunArtifact = {
  connectionId: 'c1',
  repo: 'octo/shop',
  runId: 'r1',
  branch: 'dreamstream/fix-total',
  commitSha: 'd'.repeat(40),
  status: 'passed',
  commands: ['npm ci', 'npm test'],
  steps: [{ name: 'npm test', status: 'passed' }],
  logTail: '12 tests passed'
};

const engine = (over: Partial<Record<keyof GithubEngine, any>> = {}) => ({
  account: 'octo',
  connectionId: 'c1',
  listRepos: vi.fn(async () => [REPO]),
  repo: vi.fn(async () => REPO),
  tree: vi.fn(async () => ({ repo: 'octo/shop', ref: 'main', commitSha: 'b'.repeat(40), files: [{ path: 'src/total.ts', size: 90 }], truncated: false })),
  read: vi.fn(async () => []),
  search: vi.fn(async () => []),
  activity: vi.fn(async () => ({ branches: ['main'], pulls: [], issues: [], runs: [] })),
  pull: vi.fn(async () => PULL),
  pullDiff: vi.fn(async () => ({ text: 'diff --git a b', truncated: false })),
  workspaces: vi.fn(async () => [GRANT]),
  commit: vi.fn(async (input: any) => ({
    repo: REPO,
    branch: 'dreamstream/fix-total',
    baseBranch: 'main',
    sha: 'c'.repeat(40),
    message: input.message,
    changes: [{ path: 'src/total.ts', status: 'modified', additions: 2, deletions: 1 }],
    branchCreated: true
  })),
  openPull: vi.fn(async () => PULL),
  startRun: vi.fn(async () => ({ ...RUN, status: 'queued', steps: [], logTail: undefined })),
  readRun: vi.fn(async () => RUN),
  waitForRun: vi.fn(async () => RUN),
  cancelRun: vi.fn(async () => undefined),
  approve: vi.fn(async () => {
    throw new Error('a tool pressed the button');
  }),
  revokeWorkspace: vi.fn(async () => {
    throw new Error('a tool took a repository back');
  }),
  ...over
});

const run = (name: string, args: Record<string, unknown> = {}, ctx: any = { userId: 'u1' }, signal?: AbortSignal, turn?: ToolTurn) =>
  GITHUB_TOOL_FACTORIES[name](ctx).execute(args, signal, turn);
const write = { repo: 'octo/shop', message: 'Round once', files: [{ path: 'src/total.ts', edits: [{ find: 'a', replace: 'b' }] }] };

beforeEach(() => {
  h.engine = engine();
  h.made = [];
  h.lookupFails = false;
  h.others = [];
  vi.mocked(markReconnectIfAuth).mockClear();
  h.connection = { id: 'c1', user_id: 'u1', connector_id: 'github', status: 'connected', account_identifier: 'octo', granted_scopes: [], metadata: {} };
});

describe('the tools themselves', () => {
  it('are these six, each built under its own name, none under github_', () => {
    expect(REPO_TOOL_NAMES).toEqual(['repo_browse', 'repo_read', 'repo_create', 'repo_write', 'repo_run', 'repo_ship']);
    for (const name of REPO_TOOL_NAMES) expect(GITHUB_TOOL_FACTORIES[name]({ userId: 'u1' }).name).toBe(name);
  });

  it('never approve anything or take a repository back: the engine calls are not in the source', () => {
    const source = readFileSync('server/src/ai/tools/github.ts', 'utf8');
    expect(source).not.toMatch(/\.approve\b|\[['"`]approve|\.revokeWorkspace\b|\[['"`]revokeWorkspace/);
  });

  it('are not offered where no person is at the card: the outbound MCP server and the public widget refresh', () => {
    const outbound = /const OUTBOUND_TOOL_NAMES = \[([\s\S]*?)\]/.exec(readFileSync('server/src/routes/mcp.ts', 'utf8'))?.[1] || '';
    expect(outbound).toContain("'web_search'");
    expect(outbound).not.toContain('repo_');
    expect(REFRESHABLE_TOOLS.filter((n) => n.startsWith('repo_'))).toEqual([]);
  });

  it('hand the engine this person’s connection, a token getter and the turn’s stop', async () => {
    const stop = new AbortController();
    await run('repo_browse', {}, { userId: 'u1' }, stop.signal);
    expect(h.made[0].connection).toMatchObject({ id: 'c1', userId: 'u1', connectorId: 'github' });
    expect(h.made[0].signal).toBe(stop.signal);
    expect(await h.made[0].getAccessToken()).toBe('token-of-the-test');
  });

  it('repo_run waits less than its deadline allows', () => {
    expect(REPO_RUN_WAIT_MS).toBeLessThan(toolDeadlineMs('repo_run') - 30_000);
  });
});

describe('without a linked account', () => {
  beforeEach(() => {
    h.connection = null;
  });

  it.each([
    ['repo_browse', {}, { kind: 'connect' }],
    ['repo_read', { repo: 'octo/shop', files: [{ path: 'a.ts' }] }, { kind: 'connect' }],
    ['repo_create', { name: 'habit tracker', description: 'Habits' }, { kind: 'create_repo', name: 'habit-tracker', private: true, description: 'Habits' }],
    ['repo_write', write, { kind: 'allow_repo', repo: 'octo/shop' }],
    ['repo_run', { repo: 'octo/shop', commands: ['npm test'] }, { kind: 'allow_repo', repo: 'octo/shop' }],
    ['repo_ship', { repo: 'octo/shop', action: 'issue', title: 'Crash', body: 'It crashes.' }, { kind: 'create_issue', repo: 'octo/shop', title: 'Crash', body: 'It crashes.' }],
    ['repo_ship', { repo: 'octo/shop', action: 'merge', number: 3 }, { kind: 'connect' }]
  ])('%s shows one card that carries the request, and the model is told to stop', async (name, args, request) => {
    const out = await run(name, args);
    expect(out.artifacts).toEqual([{ type: 'github_action', data: { request } }]);
    expect(out.content).toMatch(/not connected/);
    expect(out.content).toMatch(/end your turn/);
    expect(h.made).toHaveLength(0);
  });

  it('a signed-out person is asked to sign in, with no card', async () => {
    const out = await run('repo_browse', {}, {});
    expect(out.content).toMatch(/no user is signed in/);
    expect(out.artifacts).toBeUndefined();
  });

  it('a lookup that failed is not called "not connected"', async () => {
    h.lookupFails = true;
    const out = await run('repo_browse');
    expect(out.content).toMatch(/Could not look up/);
    expect(out.artifacts).toBeUndefined();
  });
});

describe('repo_browse', () => {
  it('lists repositories with what may be done in each', async () => {
    h.engine = engine({ listRepos: vi.fn(async () => [REPO, { ...REPO, id: 8, repo: 'octo/old', archived: true, private: false }, { ...REPO, id: 9, repo: 'org/lib', canPush: false }]) });
    const { content } = await run('repo_browse');
    expect(content).toMatch(/octo\/shop \(private, TypeScript, default branch main, updated 2026-12-01, you may write here\): A small shop/);
    expect(content).toMatch(/octo\/old \(public.*archived, read-only/);
    expect(content).toMatch(/org\/lib .*read-only for this account/);
  });

  it('shows files by folder, and says to ask before writing where it may not', async () => {
    h.engine = engine({ workspaces: vi.fn(async () => []) });
    const { content } = await run('repo_browse', { repo: 'shop' });
    expect(h.engine.tree).toHaveBeenCalledWith({ repo: 'octo/shop' });
    expect(content).toMatch(/src\/: total\.ts/);
    expect(content).toMatch(/You may not write here yet/);
  });

  it('does not guess between two repositories of the same name, nor invent one', async () => {
    h.engine = engine({ listRepos: vi.fn(async () => [REPO, { ...REPO, id: 9, repo: 'org/shop' }]) });
    expect((await run('repo_browse', { repo: 'shop' })).content).toMatch(/Several repositories are called shop: octo\/shop, org\/shop/);
    h.engine = engine({ listRepos: vi.fn(async () => []) });
    expect((await run('repo_browse', { repo: 'nope' })).content).toMatch(/"nope" is not one the connected account has/);
    expect(h.engine.tree).not.toHaveBeenCalled();
  });

  it('an empty search says what it does not prove', async () => {
    const { content } = await run('repo_browse', { repo: 'octo/shop', action: 'search', query: 'total' });
    expect(content).toMatch(/No match .* covers the default branch/);
  });

  it('an empty search in a fork sends the model to the files', async () => {
    h.engine = engine({ repo: vi.fn(async () => ({ ...REPO, fork: true })) });
    const { content } = await run('repo_browse', { repo: 'octo/shop', action: 'search', query: 'total' });
    expect(content).toMatch(/proves nothing: it is a fork.*leaves out most forks.*read the likely ones with repo_read/);
  });
});

describe('the text of trees and files', () => {
  it('counts installed folders, but lists one that was asked for', () => {
    const files = [
      { path: 'package.json', size: 10 },
      ...Array.from({ length: 300 }, (_, i) => ({ path: `node_modules/pkg/${i}.js`, size: 5 })),
      { path: 'dist/app.js', size: 5 }
    ];
    const tree = { repo: 'octo/shop', ref: 'main', commitSha: 'x', files, truncated: false };
    const all = formatTree(tree);
    expect(all).toMatch(/\(top\): package\.json/);
    expect(all).toMatch(/node_modules\/: 300 files, generated or installed/);
    expect(all).not.toMatch(/299\.js/);
    expect(formatTree({ ...tree, files: files.slice(-1) }, undefined, 'dist')).toBe('dist/: app.js');
  });

  it('never looks complete when it is not', () => {
    const files = Array.from({ length: 4_000 }, (_, i) => ({ path: `pkg${i % 200}/deep/file-${i}.ts`, size: 5 }));
    const text = formatTree({ repo: 'o/r', ref: 'main', commitSha: 'x', files, truncated: true }, 4_000);
    expect(text.length).toBeLessThan(5_000);
    expect(text).toMatch(/more files? in [\d,]+ more folders? .*Pass one of them as path/);
    expect(text).toMatch(/returned only part/);
  });

  it('has as many lines as the file: the break that ends the last line starts no other', () => {
    const at = { path: 'plan.md', ok: true as const, size: 10 };
    expect(formatFiles([{ ...at, text: 'one\n', startLine: 1, endLine: 1, totalLines: 1 }], 2_000)).toBe('=== plan.md (1 line)\n1| one');
    expect(formatFiles([{ ...at, text: 'one\n\n', startLine: 1, endLine: 2, totalLines: 2 }], 2_000)).toBe('=== plan.md (2 lines)\n1| one\n2| ');
    expect(formatFiles([{ ...at, text: 'one\ntwo', startLine: 1, endLine: 2, totalLines: 2 }], 2_000)).toBe('=== plan.md (2 lines)\n1| one\n2| two');
    expect(formatFiles([{ ...at, text: 'two\nthree', startLine: 2, endLine: 3, totalLines: 9 }], 2_000)).toBe('=== plan.md (lines 2 to 3 of 9)\n2| two\n3| three');
    expect(formatFiles([{ ...at, text: '', startLine: 0, endLine: 0, totalLines: 0 }], 2_000)).toBe('=== plan.md (0 lines)\n');
  });

  it('shares the room: small files whole, large ones say where to go on', () => {
    expect(fairShares([10, 1_000, 1_000], 510)).toEqual([10, 250, 250]);
    const big = Array.from({ length: 900 }, (_, i) => `const line${i + 1} = ${i + 1};`).join('\n');
    const text = formatFiles(
      [
        { path: 'small.ts', ok: true, text: 'export const a = 1;', size: 20, startLine: 1, endLine: 1, totalLines: 1 },
        { path: 'big.ts', ok: true, text: big, size: big.length, startLine: 1, endLine: 900, totalLines: 900 },
        { path: 'logo.png', ok: false, reason: 'binary' }
      ],
      6_000
    );
    expect(text.length).toBeLessThanOrEqual(6_000);
    expect(text).toMatch(/=== small\.ts \(1 line\)\n1\| export const a = 1;/);
    const next = /lines (\d+) to 900 did not fit\. Read them with files \[\{"path":"big\.ts","startLine":(\d+)\}\]/.exec(text);
    expect(next?.[1]).toBe(next?.[2]);
    expect(text).toContain(`${Number(next?.[1]) - 1}| const line${Number(next?.[1]) - 1}`);
    expect(text).toMatch(/=== logo\.png: not read, it is not a text file/);
  });
});

describe('repo_read', () => {
  it('reads twenty large files in one result under the engine’s cap', async () => {
    const text = Array.from({ length: 2_000 }, (_, i) => `line ${i} of a long file`).join('\n');
    h.engine = engine({
      read: vi.fn(async (input: any) => input.files.map((f: any) => ({ path: f.path, ok: true, text, size: text.length, startLine: 1, endLine: 2_000, totalLines: 2_000 })))
    });
    const files = Array.from({ length: 25 }, (_, i) => ({ path: `src/f${i}.ts` }));
    const { content } = await run('repo_read', { repo: 'octo/shop', ref: 'dreamstream/fix-total', files });
    expect(h.engine.read.mock.calls[0][0]).toMatchObject({ ref: 'dreamstream/fix-total' });
    expect(h.engine.read.mock.calls[0][0].files).toHaveLength(20);
    expect(content).toMatch(/5 more files were not read/);
    expect(content.length).toBeLessThan(CHAT_TOOL_OUTPUT_MAX);
    expect(content).toMatch(/=== src\/f19\.ts/);
  });

  it('a pull request comes with its diff, cut at a line when it is long', async () => {
    h.engine = engine({ pullDiff: vi.fn(async () => ({ text: Array.from({ length: 9_000 }, (_, i) => `+line ${i}`).join('\n'), truncated: false })) });
    const { content } = await run('repo_read', { repo: 'octo/shop', pull: 12 });
    expect(content).toMatch(/Pull request #12 of octo\/shop: Fix the total\nopen, draft, dreamstream\/fix-total \(aaaaaaa\) into main/);
    expect(content).toMatch(/\+line \d+\n… the rest of the diff did not fit/);
    expect(content.length).toBeLessThan(CHAT_TOOL_OUTPUT_MAX);
  });

  it('a path that leaves the repository is not read', async () => {
    const { content } = await run('repo_read', { repo: 'octo/shop', files: [{ path: '../../etc/passwd' }] });
    expect(content).toMatch(/Which files/);
    expect(h.engine.read).not.toHaveBeenCalled();
  });
});

describe('repo_create', () => {
  it('only proposes: a card, private unless public was asked for, in their own account', async () => {
    const out = await run('repo_create', { name: 'octo/habit tracker', description: 'Habits' });
    expect(out.artifacts).toEqual([
      { type: 'github_action', data: { connectionId: 'c1', account: 'octo', request: { kind: 'create_repo', name: 'habit-tracker', private: true, description: 'Habits' } } }
    ]);
    expect(out.content).toMatch(/does not exist yet/);
    expect((await run('repo_create', { name: 'site', private: false, owner: 'acme' })).artifacts?.[0].data).toMatchObject({
      request: { kind: 'create_repo', name: 'site', private: false, owner: 'acme' }
    });
  });
});

describe('repo_write', () => {
  it('commits, and says that nothing has been run', async () => {
    const out = await run('repo_write', { ...write, branch: 'fix total' });
    expect(h.engine.commit).toHaveBeenCalledWith({
      repo: 'octo/shop',
      branch: 'fix total',
      message: 'Round once',
      files: [{ path: 'src/total.ts', action: 'edit', edits: [{ find: 'a', replace: 'b' }] }]
    });
    expect(out.content).toMatch(/Committed 1 file to dreamstream\/fix-total \(new, from main\) in octo\/shop \(ccccccc\)/);
    expect(out.content).toMatch(/Not run yet/);
    expect(out.artifacts?.[0]).toMatchObject({ type: 'github_workspace', data: { connectionId: 'c1', account: 'octo', branch: 'dreamstream/fix-total', commit: { sha: 'c'.repeat(40) } } });
  });

  it('asks once for a repository that is not allowed yet, before any code is written', async () => {
    h.engine = engine({ workspaces: vi.fn(async () => []) });
    const out = await run('repo_write', { repo: 'octo/shop' });
    expect(out.artifacts?.[0].data).toEqual({ connectionId: 'c1', account: 'octo', request: { kind: 'allow_repo', repo: 'octo/shop', private: true } });
    expect(h.engine.commit).not.toHaveBeenCalled();
  });

  it.each([['allowed', [GRANT]], ['not allowed yet', []]])('a repository without a commit, %s, gets the card that adds the first one', async (_, grants) => {
    h.engine = engine({
      workspaces: vi.fn(async () => grants),
      tree: vi.fn(async () => { throw new GithubError('empty_repo', 'This repository has no files yet.'); })
    });
    const out = await run('repo_write', { repo: 'octo/shop' });
    expect(out.artifacts?.[0].data).toMatchObject({ request: { kind: 'allow_repo', repo: 'octo/shop', private: true, empty: true } });
    expect(out.content).toMatch(/adds a first README/);
    // Any other call there says which one leads out of it.
    expect((await run('repo_browse', { repo: 'octo/shop' })).content).toMatch(/call repo_write with only `repo`/);
  });

  it('one that could not be looked at is not called empty', async () => {
    h.engine = engine({ workspaces: vi.fn(async () => []), tree: vi.fn(async () => { throw new GithubError('unavailable', 'GitHub did not answer.'); }) });
    expect(JSON.stringify((await run('repo_write', { repo: 'octo/shop' })).artifacts)).toMatch(/allow_repo(?!.*empty)/);
  });

  it('work that started from another branch names it for the pull request', async () => {
    const commit = h.engine.commit;
    h.engine = engine({ commit: vi.fn(async (input: any) => ({ ...(await commit(input)), baseBranch: 'develop' })) });
    expect((await run('repo_write', { ...write, baseBranch: 'develop' })).content).toMatch(/\(new, from develop\)[\s\S]*open its pull request with baseBranch "develop"/);
    h.engine = engine();
    expect((await run('repo_write', write)).content).not.toMatch(/baseBranch/);
  });

  it('a branch whose start is not known claims none, in the words and on the card', async () => {
    const commit = h.engine.commit;
    h.engine = engine({ commit: vi.fn(async (input: any) => ({ ...(await commit(input)), baseBranch: undefined, branchCreated: false })) });
    const out = await run('repo_write', write);
    expect(out.content).toMatch(/^Committed 1 file to dreamstream\/fix-total in octo\/shop/);
    expect(out.content).not.toMatch(/undefined|belongs to/);
    expect(out.artifacts?.[0].data).not.toHaveProperty('baseBranch');
  });

  it('shows no card where a button could not help', async () => {
    h.engine = engine({ workspaces: vi.fn(async () => []), repo: vi.fn(async () => ({ ...REPO, canPush: false })) });
    const out = await run('repo_write', { repo: 'octo/shop' });
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toMatch(/can read it but not write to it/);
  });

  it('a workflow file comes back as the card that shows it, with nothing committed', async () => {
    const request = { kind: 'commit_automation' as const, repo: 'octo/shop', branch: 'dreamstream/ci', message: 'Add CI', files: [{ path: '.github/workflows/ci.yml', content: 'on: push' }] };
    h.engine = engine({ commit: vi.fn(async () => { throw new GithubNeedsApprovalError(request, 'The person reads it first; nothing has been committed.'); }) });
    const out = await run('repo_write', { repo: 'octo/shop', message: 'Add CI', files: [{ path: '.github/workflows/ci.yml', content: 'on: push' }] });
    expect(out.artifacts).toEqual([{ type: 'github_action', data: { connectionId: 'c1', account: 'octo', request } }]);
    expect(out.content).toMatch(/nothing has been committed\. A card with a button is on screen/);
    expect(h.engine.approve).not.toHaveBeenCalled();
  });

  it.each([
    [{ files: [{ path: 'a.ts' }] }, /a\.ts has no content, edits or delete/],
    [{ files: [{ path: 'a.ts', sentCharacters: 900 }] }, /a\.ts has no content, edits or delete/],
    [{ files: [{ path: '../a.ts', content: 'x' }] }, /no usable path/],
    [{ files: [{ path: 'a.ts', content: 'x' }, { path: 'a.ts', content: 'y' }] }, /is there twice/],
    [{ files: [{ path: 'a.ts', edits: [{ find: '', replace: 'x' }] }] }, /needs `find`/],
    [{ message: '' }, /say what the change does/]
  ])('refuses a commit that is not complete: %j', async (over, why) => {
    const out = await run('repo_write', { ...write, ...over });
    expect(out.content).toMatch(/^Nothing was committed/);
    expect(out.content).toMatch(why);
    expect(h.engine.commit).not.toHaveBeenCalled();
  });

  it('a call that was cut off is named as that', async () => {
    const out = await run('repo_write', { path: 'src/a.ts', content: 'half a fi' });
    expect(out.content).toMatch(/cut off before it was complete/);
    expect(h.engine.commit).not.toHaveBeenCalled();
  });

  it('keeps a credential out of the repository, and does not repeat it', async () => {
    const key = `ghp_${'aB3dE5gH7jK9'.repeat(3)}`;
    for (const over of [{ files: [{ path: 'config.ts', content: `const t = '${key}'` }] }, { message: `Use ${key}` }]) {
      const out = await run('repo_write', { ...write, ...over });
      expect(out.content).toMatch(/looks like a real credential/);
      expect(out.content).not.toContain(key);
      expect(out.notice?.level).toBe('warn');
    }
    expect((await run('repo_run', { repo: 'octo/shop', commands: [`curl -H "x: ${key}"`] })).content).toMatch(/a command holds/);
    expect((await run('repo_ship', { repo: 'octo/shop', action: 'issue', title: 'Token', body: key })).content).toMatch(/the issue holds/);
    expect(h.engine.commit).not.toHaveBeenCalled();
    expect(h.engine.startRun).not.toHaveBeenCalled();
  });
});

describe('repo_run', () => {
  it('starts, waits and reports what ran', async () => {
    const out = await run('repo_run', { repo: 'octo/shop', branch: 'dreamstream/fix-total', commands: 'npm ci\nnpm test', environment: { languages: { node: 22 } }, timeoutMinutes: 90 });
    expect(h.engine.startRun).toHaveBeenCalledWith({
      repo: 'octo/shop',
      branch: 'dreamstream/fix-total',
      commands: ['npm ci', 'npm test'],
      environment: { languages: { node: '22' } },
      timeoutMinutes: 20
    });
    expect(h.engine.waitForRun).toHaveBeenCalledWith({ repo: 'octo/shop', runId: 'r1', maxMs: REPO_RUN_WAIT_MS });
    expect(out.content).toMatch(/on dreamstream\/fix-total \(commit ddddddd\): passed\.\nEvery command ended without an error/);
    expect(out.content).toMatch(/12 tests passed/);
    expect(out.artifacts?.[0]).toMatchObject({ type: 'github_run', data: { runId: 'r1', connectionId: 'c1', status: 'passed' } });
  });

  it('a run that is still going has not passed, and can be looked at again', async () => {
    h.engine = engine({ waitForRun: vi.fn(async () => ({ ...RUN, status: 'running', logTail: undefined })) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] });
    expect(out.content).toMatch(/still running/);
    expect(out.content).toMatch(/It has NOT passed\. Look again with repo_run \{"repo":"octo\/shop","runId":"r1"\}/);
    await run('repo_run', { repo: 'octo/shop', runId: 'r1' });
    expect(h.engine.startRun).toHaveBeenCalledTimes(1);
  });

  it('a failed run is not called working', async () => {
    h.engine = engine({ waitForRun: vi.fn(async () => ({ ...RUN, status: 'failed', logTail: 'TypeError: x' })) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] });
    expect(out.content).toMatch(/: failed\.\nDo not say the code works/);
    expect(out.content).toMatch(/TypeError: x/);
  });

  it('a started run is not lost when its state cannot be read', async () => {
    h.engine = engine({ waitForRun: vi.fn(async () => { throw new GithubError('unavailable', 'GitHub did not answer.'); }) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] });
    expect(out.content).toMatch(/It started, but its state could not be read/);
    expect(out.content).toMatch(/"runId":"r1"/);
  });

  it('shows the run as soon as it exists, before the wait for it', async () => {
    const announce = vi.fn();
    h.engine = engine({ waitForRun: vi.fn(async () => { expect(announce).toHaveBeenCalledTimes(1); return RUN; }) });
    await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] }, undefined, undefined, { announce });
    expect(announce).toHaveBeenCalledWith({ type: 'github_run', data: expect.objectContaining({ runId: 'r1', status: 'queued', commands: ['npm ci', 'npm test'], connectionId: 'c1' }) });
  });

  it('keeps what was started when GitHub says nothing about it yet', async () => {
    h.engine = engine({ waitForRun: vi.fn(async () => ({ connectionId: 'c1', repo: 'octo/shop', runId: 'r1', branch: 'dreamstream-run/r1', status: 'queued', commands: [], steps: [] })) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm ci', 'npm test'] });
    expect(out.artifacts?.[0].data).toMatchObject({ branch: 'dreamstream/fix-total', commands: ['npm ci', 'npm test'], commitSha: RUN.commitSha, status: 'queued' });
    expect(out.content).toMatch(/on dreamstream\/fix-total .*waiting for a machine[\s\S]*\$ npm ci\n\$ npm test/);
  });

  describe('when the person stops the turn', () => {
    const forever = () => vi.fn(() => new Promise(() => undefined));
    const start = async (over: Record<string, unknown>, tool = GITHUB_TOOL_FACTORIES.repo_run({ userId: 'u1' })) => {
      h.engine = engine(over);
      const stop = new AbortController();
      const work = tool.execute({ repo: 'octo/shop', commands: ['npm test'] }, stop.signal, { stop: stop.signal });
      await vi.waitFor(() => expect(h.engine.waitForRun).toHaveBeenCalled());
      return { stop, work, tool };
    };

    it('the run it started is stopped at once, and only once', async () => {
      const { stop } = await start({ waitForRun: forever() });
      expect(h.engine.cancelRun).not.toHaveBeenCalled();
      stop.abort();
      expect(h.engine.cancelRun).toHaveBeenCalledTimes(1);
      expect(h.engine.cancelRun).toHaveBeenCalledWith({ repo: 'octo/shop', runId: 'r1' });
    });

    it('also in a later step, while the run is still going; not when it has finished', async () => {
      const still = await start({ waitForRun: vi.fn(async () => ({ ...RUN, status: 'running' })) });
      await still.work;
      still.stop.abort();
      expect(h.engine.cancelRun).toHaveBeenCalledTimes(1);

      const done = await start({ waitForRun: vi.fn(async () => ({ ...RUN, status: 'running' })) });
      await done.work;
      h.engine.waitForRun.mockResolvedValue(RUN);
      await done.tool.execute({ repo: 'octo/shop', runId: 'r1' });
      done.stop.abort();
      expect(h.engine.cancelRun).not.toHaveBeenCalled();
    });

    it('a stop that came while the run was being started still reaches it', async () => {
      const stop = new AbortController();
      const started = { ...RUN, status: 'queued', steps: [] };
      h.engine = engine({ startRun: vi.fn(async () => { stop.abort(); return started; }), waitForRun: vi.fn(async () => started) });
      await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] }, undefined, stop.signal);
      expect(h.engine.cancelRun).toHaveBeenCalledWith({ repo: 'octo/shop', runId: 'r1' });
    });

    it('a run that was only looked at goes on, and so does one whose tool ran out of its own time', async () => {
      h.engine = engine({ waitForRun: forever() });
      const stop = new AbortController();
      void GITHUB_TOOL_FACTORIES.repo_run({ userId: 'u1' }).execute({ repo: 'octo/shop', runId: 'r1' }, stop.signal, { stop: stop.signal });
      await vi.waitFor(() => expect(h.engine.waitForRun).toHaveBeenCalled());
      stop.abort();
      const turn = new AbortController();
      const deadline = new AbortController();
      void GITHUB_TOOL_FACTORIES.repo_run({ userId: 'u1' }).execute({ repo: 'octo/shop', commands: ['npm test'] }, deadline.signal, { stop: turn.signal });
      await vi.waitFor(() => expect(h.engine.waitForRun).toHaveBeenCalledTimes(2));
      deadline.abort();
      expect(h.engine.cancelRun).not.toHaveBeenCalled();
    });
  });

  it('a sign-in that ends during the run does not lose the run', async () => {
    h.engine = engine({ waitForRun: vi.fn(async () => { throw new ConnectorAuthError('unauthorized', 'GitHub no longer accepts this connection.'); }) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] });
    expect(out.artifacts?.[0]).toMatchObject({ type: 'github_run', data: { runId: 'r1' } });
    expect(out.content).toMatch(/It started, but its state could not be read/);
  });

  it('names every address a database of the run has', () => {
    const { parameters } = GITHUB_TOOL_FACTORIES.repo_run();
    const { description } = (parameters as any).properties.environment.properties.services;
    const names = RUN_SERVICES.flatMap((s) => runWorkflow('r1abcdef-123456', { commands: ['true'], environment: { services: [s] }, timeoutMinutes: 1 }).match(/\b[A-Z]+_URL\b/g) || []);
    expect(names.length).toBeGreaterThanOrEqual(RUN_SERVICES.length);
    for (const name of names) expect(description).toContain(name);
  });

  it('a start that GitHub did not answer sends the model to look before it starts another', async () => {
    h.engine = engine({ startRun: vi.fn(async () => { throw new GithubError('unavailable', 'GitHub could not be reached.'); }) });
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['npm test'] });
    expect(h.engine.startRun).toHaveBeenCalledTimes(1);
    expect(out.content).toMatch(/^GitHub could not be reached\. Before you start another run, look at the latest workflow runs.*dreamstream-run\//);
    expect(out.artifacts).toBeUndefined();
  });

  it('tells the model that a command which ends the shell keeps a run from passing', () => {
    expect(GITHUB_TOOL_FACTORIES.repo_run().description).toMatch(/Never end a command with exit or exec: a run passes only when its script reaches the end\./);
  });

  it('says which part of the environment does not exist', async () => {
    const out = await run('repo_run', { repo: 'octo/shop', commands: ['make'], environment: { languages: { cobol: '1' }, services: ['oracle'] } });
    expect(out.content).toMatch(/Not set up.*cobol 1, oracle/);
    expect(out.content).toContain(RUN_LANGUAGES.join(', '));
  });
});

describe('repo_ship', () => {
  it('opens a draft pull request without asking', async () => {
    const out = await run('repo_ship', { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/fix-total', title: 'Fix the total', body: 'Why' });
    expect(out.content).toMatch(/Draft pull request #12 of octo\/shop is open/);
    expect(out.content).toMatch(/not merged/);
    expect(out.artifacts?.[0]).toMatchObject({ type: 'github_workspace', data: { pull: { number: 12, draft: true, state: 'open' } } });
  });

  it('the pull request goes where it was asked to go', async () => {
    const args = { repo: 'octo/shop', action: 'pull_request', branch: 'dreamstream/fix-total', title: 'Fix the total' };
    await run('repo_ship', args);
    expect(h.engine.openPull).toHaveBeenLastCalledWith({ repo: 'octo/shop', branch: 'dreamstream/fix-total', title: 'Fix the total', body: '' });
    await run('repo_ship', { ...args, baseBranch: 'develop' });
    expect(h.engine.openPull).toHaveBeenLastCalledWith(expect.objectContaining({ baseBranch: 'develop' }));
  });

  it('a merge card names the files GitHub runs by itself, and says when it may not name all', async () => {
    const paths = Array.from({ length: 12 }, (_, i) => `.github/workflows/w${i}.yml`);
    h.engine = engine({ pull: vi.fn(async () => ({ ...PULL, automationPaths: paths, filesTruncated: true })) });
    const out = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: 12 });
    expect(out.artifacts?.[0].data).toMatchObject({ request: { kind: 'merge_pull', automationPaths: paths, filesTruncated: true } });
    expect(out.content).toMatch(/Nothing was merged\. This pull request changes files that GitHub runs by itself.*w0\.yml.*w9\.yml, and 2 more\. Name them/);
    expect(out.content).toMatch(/more files than could be listed/);
    h.engine = engine();
    const plain = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: 12 });
    expect(Object.keys((plain.artifacts?.[0].data as any).request)).not.toEqual(expect.arrayContaining(['automationPaths']));
    expect(plain.content).not.toMatch(/runs by itself|could be listed/);
  });

  it('a merge and an issue only show a card, for exactly what was looked at', async () => {
    const merge = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: 12 });
    expect(merge.artifacts?.[0].data).toMatchObject({
      request: { kind: 'merge_pull', repo: 'octo/shop', number: 12, headSha: 'a'.repeat(40), baseBranch: 'main', draft: true }
    });
    expect(merge.content).toMatch(/Nothing was merged/);
    const issue = await run('repo_ship', { repo: 'octo/shop', action: 'issue', title: 'Crash' });
    expect(issue.artifacts?.[0].data).toMatchObject({ request: { kind: 'create_issue', title: 'Crash', body: '' } });
    expect(h.engine.approve).not.toHaveBeenCalled();
  });

  it.each([
    [{ state: 'merged' as const }, /already merged/],
    [{ mergeable: false }, /conflicts with main/]
  ])('no merge card for a pull request that cannot be merged: %j', async (over, why) => {
    h.engine = engine({ pull: vi.fn(async () => ({ ...PULL, ...over })) });
    const out = await run('repo_ship', { repo: 'octo/shop', action: 'merge', number: 12 });
    expect(out.artifacts).toBeUndefined();
    expect(out.content).toMatch(why);
  });
});

describe('when GitHub refuses', () => {
  it.each([
    ['not_found', /Check the name/, false],
    ['forbidden', /do not try another way around/, true],
    ['conflict', /Read it again/, false],
    ['actions_disabled', /never claim the code was tested/, true],
    ['unavailable', /Do not guess/, false]
  ] as const)('%s becomes a plain result with a next step', async (problem, next, notice) => {
    h.engine = engine({ commit: vi.fn(async () => { throw new GithubError(problem, 'GitHub said no.'); }) });
    const out = await run('repo_write', write);
    expect(out.content).toMatch(/^GitHub said no\./);
    expect(out.content).toMatch(next);
    expect(Boolean(out.notice?.fix)).toBe(notice);
  });

  it('a limit says how long to wait', async () => {
    h.engine = engine({ listRepos: vi.fn(async () => { throw new GithubError('rate_limited', 'GitHub is limiting requests.', 130); }) });
    const out = await run('repo_browse');
    expect(out.content).toMatch(/wait 3 minutes/);
    expect(out.notice?.level).toBe('warn');
  });

  it('a lost sign-in asks for a new one, on a card, and the connection says so everywhere else too', async () => {
    const gone = new ConnectorAuthError('unauthorized', 'revoked');
    h.engine = engine({ listRepos: vi.fn(async () => { throw gone; }), commit: vi.fn(async () => { throw gone; }) });
    const out = await run('repo_browse');
    expect(out.content).toMatch(/no longer accepts the saved sign-in.*A card with a button is on screen/);
    // Without a connection, as for a person who never linked one: the card signs in and carries on.
    expect(out.artifacts).toEqual([{ type: 'github_action', data: { request: { kind: 'connect' } } }]);
    expect(out.notice?.level).toBe('warn');
    expect(markReconnectIfAuth).toHaveBeenCalledWith(h.connection, gone);
    expect((await run('repo_write', write)).artifacts).toEqual([{ type: 'github_action', data: { request: { kind: 'allow_repo', repo: 'octo/shop' } } }]);
    // The yes they gave before stays with the connection.
    h.connection.metadata = { github: { workspaces: [GRANT] } };
    expect((await run('repo_write', write)).artifacts).toEqual([{ type: 'github_action', data: { request: { kind: 'connect' } } }]);
  });

  it('a sign-in that could not be marked as lost still shows its card', async () => {
    vi.mocked(markReconnectIfAuth).mockRejectedValueOnce(new Error('db down'));
    h.engine = engine({ listRepos: vi.fn(async () => { throw new ConnectorAuthError('revoked', 'revoked'); }) });
    expect((await run('repo_browse')).artifacts).toHaveLength(1);
  });

  it('an error that is not the engine’s own keeps its words to itself', async () => {
    h.engine = engine({ listRepos: vi.fn(async () => { throw new Error('connect ECONNREFUSED 10.0.0.1 token-of-the-test'); }) });
    const out = await run('repo_browse');
    expect(out.content).not.toMatch(/ECONNREFUSED|token-of-the-test/);
    expect(out.content).toMatch(/The GitHub request failed/);
  });

  it('a stopped turn ends instead of answering', async () => {
    const stop = new AbortController();
    h.engine = engine({ listRepos: vi.fn(async () => { stop.abort(); throw new Error('aborted'); }) });
    await expect(run('repo_browse', {}, { userId: 'u1' }, stop.signal)).rejects.toThrow('aborted');
  });
});

describe('which of several GitHub accounts', () => {
  const row = (id: string, over: Record<string, unknown> = {}, linkedAt?: string) => ({
    id,
    user_id: 'u1',
    connector_id: 'github',
    status: 'connected',
    account_identifier: id,
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
    metadata: linkedAt ? { github: { linkedAt } } : {},
    ...over
  }) as any;
  const pick = (...rows: any[]) => {
    const both = [pickGithubConnection(rows)?.id, pickGithubConnection([...rows].reverse())?.id];
    expect(both[0]).toBe(both[1]);
    return both[0];
  };

  it('the one linked last, whatever was changed on another since', () => {
    expect(pick(row('a', { updated_at: '2026-12-30T00:00:00Z' }, '2026-11-01T00:00:00Z'), row('b', {}, '2026-12-01T00:00:00Z'))).toBe('b');
  });

  it('one that works before one that needs a new sign-in', () => {
    for (const status of ['expired', 'error']) expect(pick(row('a', {}, '2026-11-01T00:00:00Z'), row('b', { status }, '2026-12-01T00:00:00Z')), status).toBe('a');
    expect(pick(row('a', { status: 'syncing' }), row('b', { status: 'expired' }, '2026-12-01T00:00:00Z'))).toBe('a');
    expect(pick(row('b', { status: 'expired' }))).toBe('b');
  });

  it('without a note of when, the one made last; never a disconnected or another service’s', () => {
    expect(pick(row('a'), row('b', { created_at: '2026-12-01T00:00:00Z' }))).toBe('b');
    expect(pick(row('a', { status: 'disconnected' }), row('m', { connector_id: 'gmail' }))).toBeUndefined();
  });

  it('is the one the tools act as', async () => {
    h.others = [row('old', { updated_at: '2026-12-31T00:00:00Z' }, '2026-11-01T00:00:00Z'), row('new', {}, '2026-12-01T00:00:00Z')];
    h.connection = null;
    await run('repo_browse');
    expect(h.made[0].connection).toMatchObject({ id: 'new' });
  });
});
