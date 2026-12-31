// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = vi.hoisted(() => new Map<string, any>());
vi.mock('../store.js', () => ({
  getConnection: vi.fn(async (id: string) => structuredClone(rows.get(id) ?? null)),
  changeConnectionMetadata: vi.fn(async (id: string, change: (current: any) => unknown) => {
    if (rows.has(id)) rows.get(id).metadata = structuredClone(change(structuredClone(rows.get(id).metadata)));
  })
}));

import { createGithubEngine } from './engine.js';
import type { GithubEngine } from './contract.js';
import { FakeGithub, LOG_HOST, reply, type FakeRepo } from './github.fake.js';
import { newRunId, OUTPUT_ENDS, OUTPUT_STARTS, RUN_SCRIPT_PATH, RUN_WORKFLOW_PATH } from './workflowFile.js';

const TOKEN = 'gho_test0000000000000000000000000000';
const START = Date.parse('2026-12-30T10:00:00Z');

let github: FakeGithub;
let repo: FakeRepo;
let engine: GithubEngine;
let clock: number;
let stop: AbortController;

const connect = (fetchImpl: typeof fetch): GithubEngine =>
  createGithubEngine({
    connection: { id: 'c1', userId: 'u1', connectorId: 'github', accountIdentifier: 'octo', grantedScopes: [], metadata: {} },
    getAccessToken: async () => TOKEN,
    fetchImpl,
    signal: stop.signal,
    now: () => clock,
    sleep: async (ms, signal) => {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      clock += ms;
    }
  });

beforeEach(() => {
  clock = START;
  stop = new AbortController();
  github = new FakeGithub();
  repo = github.addRepo('app', {
    'package.json': '{}',
    'apps/web/index.ts': 'x',
    '.github/workflows/deploy.yml': 'on: push',
    '.github/workflows/nested/more.yml': 'on: push',
    '.github/CODEOWNERS': '* @octo'
  });
  rows.clear();
  rows.set('c1', {
    id: 'c1',
    user_id: 'u1',
    metadata: { github: { workspaces: [{ repoId: repo.id, repo: 'octo/app', createdHere: false, grantedAt: '2026-12-01T00:00:00.000Z' }] } }
  });
  engine = connect(github.fetch);
});

const refusalOf = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error('expected a refusal');
};

const start = (over: Partial<Parameters<GithubEngine['startRun']>[0]> = {}) => engine.startRun({ repo: 'octo/app', commands: ['npm test'], ...over });
const branchOf = (runId: string): string => `dreamstream-run/${runId}`;
const STEPS = [
  { name: 'Set up job', status: 'completed', conclusion: 'success' },
  { name: 'Initialize containers', status: 'completed', conclusion: 'success' },
  { name: 'Get the code', status: 'completed', conclusion: 'success' },
  { name: 'Run the commands', status: 'completed', conclusion: 'failure' },
  { name: 'Post Get the code', status: 'completed', conclusion: 'skipped' },
  { name: 'Complete job', status: 'completed', conclusion: 'success' }
];
const LOG = [OUTPUT_STARTS, '$ npm test', '1 failed', OUTPUT_ENDS, '##[error]Process completed with exit code 1.'].map((l) => `2026-12-30T10:00:06.0000000Z ${l}`).join('\n');

describe('starting a run', () => {
  it('is one commit on a branch of its own, with the repository’s own workflows left out', async () => {
    const main = repo.refs.get('main');
    const run = await start({ environment: { languages: { node: '22' } }, directory: 'apps/web' });
    expect(run).toMatchObject({
      connectionId: 'c1',
      repo: 'octo/app',
      branch: 'main',
      commitSha: main,
      status: 'queued',
      commands: ['npm test'],
      environment: { languages: { node: '22' } },
      startedAt: '2026-12-30T10:00:00.000Z'
    });
    const branch = branchOf(run.runId);
    expect(repo.commits.get(repo.refs.get(branch) as string)?.parents).toEqual([main]);
    expect([...repo.filesAt(branch).keys()].sort()).toEqual(
      ['.dreamstream/.gitattributes', RUN_SCRIPT_PATH, '.github/CODEOWNERS', RUN_WORKFLOW_PATH, 'apps/web/index.ts', 'package.json'].sort()
    );
    expect(repo.text(branch, RUN_SCRIPT_PATH)).toContain("eval 'npm test'");
    expect(repo.refs.get('main')).toBe(main);
    expect([...repo.refs.keys()]).toEqual(['main', branch]);
  });

  it('runs the agent’s usual branch when there is one, or the branch it is told to', async () => {
    await engine.commit({ repo: 'octo/app', message: 'm', files: [{ path: 'x', action: 'write', content: '1' }] });
    expect((await start()).branch).toBe('dreamstream/work');
    expect((await start({ branch: 'main' })).branch).toBe('main');
    expect((await start({ branch: 'work' })).branch).toBe('dreamstream/work');
    expect(await refusalOf(start({ branch: 'nope' }))).toMatchObject({ problem: 'not_found' });
  });

  it('says that Actions is off instead of pushing a branch nothing will run', async () => {
    repo.actionsEnabled = false;
    expect(await refusalOf(start())).toMatchObject({ problem: 'actions_disabled' });
    expect(github.writes()).toEqual([]);
  });

  it('refuses a folder that is not there', async () => {
    expect(await refusalOf(start({ directory: 'apps/nope' }))).toMatchObject({ problem: 'invalid', message: expect.stringContaining('apps/nope') });
    expect(await refusalOf(start({ directory: 'package.json' }))).toMatchObject({ problem: 'invalid' });
    expect(github.writes()).toEqual([]);
  });

  it('refuses a repository whose own workflows GitHub does not list completely, since they would start with the run', async () => {
    repo.treesTruncated = true;
    expect(await refusalOf(start())).toMatchObject({ problem: 'invalid', message: expect.stringContaining('more files under .github/workflows than GitHub lists at once') });
    expect(github.writes()).toEqual([]);
  });

  it('sweeps old run branches, and nothing else', async () => {
    const main = repo.refs.get('main') as string;
    const old = branchOf(newRunId(START - 7 * 3_600_000));
    const recent = branchOf(newRunId(START - 3_600_000));
    for (const branch of [old, recent, 'dreamstream-run/kept-by-hand', 'dreamstream/work']) repo.refs.set(branch, main);
    const run = await start();
    expect([...repo.refs.keys()].sort()).toEqual([branchOf(run.runId), 'dreamstream-run/kept-by-hand', 'dreamstream/work', 'main', recent].sort());
  });
});

describe('a run whose start GitHub did not answer', () => {
  type Send = () => Promise<Response>;
  /** GitHub gets the push that starts the run through `answer`, which decides what comes back. */
  const pushing = (answer: (send: Send) => Promise<Response>): void => {
    engine = connect(async (url, init) => {
      const send: Send = () => github.fetch(url, { ...init, signal: undefined });
      return init?.method === 'POST' && String(url).endsWith('/git/refs') ? answer(send) : github.fetch(url, init);
    });
  };
  const runBranches = () => [...repo.refs.keys()].filter((branch) => branch.startsWith('dreamstream-run/'));
  const aborted = (): never => {
    stop.abort();
    throw new DOMException('Aborted', 'AbortError');
  };

  it.each([
    ['an error on the way back', async () => reply(502, {})],
    ['a lost connection', async () => { throw new TypeError('socket hang up'); }]
  ])('goes on when it is there: %s', async (_what, end) => {
    pushing((send) => send().then(end));
    const run = await start();
    expect(run).toMatchObject({ status: 'queued', branch: 'main', commands: ['npm test'] });
    expect(runBranches()).toEqual([branchOf(run.runId)]);
    expect(repo.runs).toHaveLength(1);
    expect((await engine.readRun({ repo: 'octo/app', runId: run.runId })).status).toBe('queued');
  });

  it('is refused when it is not there', async () => {
    pushing(async () => reply(502, {}));
    expect(await refusalOf(start())).toMatchObject({ problem: 'unavailable' });
    expect([repo.runs, runBranches()]).toEqual([[], []]);
  });

  it('is cancelled when nobody can see whether it is there', async () => {
    pushing(async (send) => {
      await send();
      github.onRequest = (r) => (/\/git\/ref\//.test(r.path) ? reply(503, {}) : undefined);
      return reply(502, {});
    });
    expect(await refusalOf(start())).toMatchObject({ problem: 'unavailable' });
    expect(repo.runs).toMatchObject([{ conclusion: 'cancelled' }]);
    expect(runBranches()).toEqual([]);
  });

  it('is cancelled when the person stops the turn meanwhile', async () => {
    pushing((send) => send().then(aborted));
    expect(await refusalOf(start())).toMatchObject({ name: 'AbortError' });
    expect(repo.runs).toMatchObject([{ conclusion: 'cancelled' }]);
    expect(runBranches()).toEqual([]);
  });

  it('is cancelled too when GitHub gets to it only after the person has stopped', async () => {
    let late: Send | null = null;
    pushing(async (send) => {
      late = send;
      return aborted();
    });
    github.onRequest = (r) => {
      if (!late || !r.path.endsWith('/actions/runs') || clock < START + 2_000) return;
      const send = late;
      late = null;
      void send();
    };
    expect(await refusalOf(start())).toMatchObject({ name: 'AbortError' });
    expect(repo.runs).toMatchObject([{ conclusion: 'cancelled' }]);
    expect(runBranches()).toEqual([]);
  });

  it('gives the person’s stop back even when nothing can be cleaned up', async () => {
    pushing((send) => send().then(aborted));
    github.onRequest = (r) => (r.method === 'DELETE' || r.path.includes('/actions/runs') ? reply(500, {}) : undefined);
    expect(await refusalOf(start())).toMatchObject({ name: 'AbortError' });
  });

  it('is not looked for when GitHub refused it', async () => {
    pushing(async () => reply(403, { message: 'Resource not accessible by personal access token' }));
    expect(await refusalOf(start())).toMatchObject({ problem: 'forbidden' });
    expect(github.seen.filter((r) => r.method === 'DELETE' || r.path.endsWith('/actions/runs'))).toEqual([]);
  });
});

describe('reading a run', () => {
  it('shows it waiting, running and finished, then removes its branch', async () => {
    const { runId } = await start();
    expect((await engine.readRun({ repo: 'octo/app', runId })).status).toBe('queued');
    github.setRun(repo, branchOf(runId), { status: 'in_progress', steps: [{ name: 'Run the commands', status: 'in_progress' }] });
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'running', steps: [{ name: 'Run the commands', status: 'running' }] });

    github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'failure', steps: STEPS, log: LOG });
    const done = await engine.readRun({ repo: 'octo/app', runId });
    expect(done).toMatchObject({
      status: 'failed',
      branch: 'main',
      commands: ['npm test'],
      htmlUrl: `https://github.com/octo/app/actions/runs/${repo.runs[0].id}`,
      startedAt: '2026-12-30T10:00:05.000Z',
      finishedAt: '2026-12-30T10:00:35.000Z',
      logTail: '$ npm test\n1 failed\nError: Process completed with exit code 1.',
      logTruncated: false,
      steps: [
        { name: 'Start the services', status: 'passed' },
        { name: 'Get the code', status: 'passed' },
        { name: 'Run the commands', status: 'failed' }
      ]
    });
    expect(repo.refs.has(branchOf(runId))).toBe(false);

    // The card asks again after a reload: everything is still there without the branch.
    expect(await engine.readRun({ repo: 'octo/app', runId })).toEqual(done);
  });

  it('fetches the log from its own address without the token', async () => {
    const { runId } = await start();
    github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'success', steps: STEPS, log: LOG });
    await engine.readRun({ repo: 'octo/app', runId });
    const [download] = github.seen.filter((r) => r.url.startsWith(LOG_HOST));
    expect(download.headers.authorization).toBeUndefined();
    expect(JSON.stringify(download)).not.toContain(TOKEN);
  });

  it('waits a little for a log that is not there yet, and says so when it never comes', async () => {
    const { runId } = await start();
    const job = github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'success', steps: STEPS });
    github.onRequest = (request) => {
      if (request.path.endsWith('/logs') && clock > START + 1_000) repo.logs.set(job, LOG);
    };
    expect((await engine.readRun({ repo: 'octo/app', runId })).logTail).toContain('$ npm test');
    github.onRequest = null;
    repo.logs.clear();
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'passed', message: expect.stringContaining('could not be read') });
  });

  it('tells a stopped run from one that ran out of time', async () => {
    const { runId } = await start({ timeoutMinutes: 2 });
    github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'cancelled', steps: STEPS, log: LOG, seconds: 20 });
    expect((await engine.readRun({ repo: 'octo/app', runId })).status).toBe('cancelled');
    github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'cancelled', steps: STEPS, log: LOG, seconds: 121 });
    expect((await engine.readRun({ repo: 'octo/app', runId })).status).toBe('timed_out');
  });

  it('gives GitHub’s reason when it refused to start the job', async () => {
    const { runId } = await start();
    const job = github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'failure', steps: [] });
    repo.annotations.set(job, [{ message: 'The job was not started because recent account payments have failed.' }]);
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'not_started', message: expect.stringContaining('payments have failed') });
  });

  it('gives up on a run GitHub never took, and clears its branch away', async () => {
    repo.startsRuns = false;
    const { runId } = await start();
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'queued', commands: ['npm test'] });
    clock += 76_000;
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'not_started', message: expect.any(String), commands: ['npm test'] });
    expect(repo.refs.has(branchOf(runId))).toBe(false);
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'not_started', message: expect.stringContaining('no longer on GitHub') });
  });

  it('leaves the branch alone once the repository was taken back', async () => {
    const { runId } = await start();
    github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'success', steps: STEPS, log: LOG });
    rows.get('c1').metadata.github.workspaces = [];
    expect((await engine.readRun({ repo: 'octo/app', runId })).status).toBe('passed');
    expect(repo.refs.has(branchOf(runId))).toBe(true);
  });

  it('refuses an id that is not one', async () => {
    for (const runId of ['', '../main', 'main', `${newRunId(START)}/x`]) {
      expect(await refusalOf(engine.readRun({ repo: 'octo/app', runId }))).toMatchObject({ problem: 'invalid' });
      expect(await refusalOf(engine.waitForRun({ repo: 'octo/app', runId, maxMs: 1 }))).toMatchObject({ problem: 'invalid' });
    }
  });
});

describe('stopping a run', () => {
  const cancels = () => github.seen.filter((r) => r.method === 'POST' && r.path.endsWith('/cancel'));

  it('cancels it and takes its branch away, although the turn’s own signal has fired', async () => {
    const { runId } = await start();
    github.setRun(repo, branchOf(runId), { status: 'in_progress' });
    stop.abort();
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(cancels().map((r) => r.path)).toEqual([`/repos/octo/app/actions/runs/${repo.runs[0].id}/cancel`]);
    expect(repo.runs[0]).toMatchObject({ status: 'completed', conclusion: 'cancelled' });
    expect([...repo.refs.keys()]).toEqual(['main']);
    // Asked twice, there is nothing left to do, and that is no error.
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(cancels()).toHaveLength(1);
  });

  it('takes away the branch of a run GitHub never started', async () => {
    repo.startsRuns = false;
    const { runId } = await start();
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(repo.refs.has(branchOf(runId))).toBe(false);
    expect(cancels()).toEqual([]);
    clock = START + 11_000;
    expect(await engine.readRun({ repo: 'octo/app', runId })).toMatchObject({ status: 'not_started', message: expect.stringContaining('no longer on GitHub') });
  });

  it('cancels one that GitHub shows only a little later', async () => {
    const { runId } = await start();
    repo.looksBeforeRunShows = 2;
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(cancels()).toHaveLength(1);
    expect(clock - START).toBeLessThan(8_000);
  });

  it('never throws, and leaves the branch out of the way even when the run cannot be cancelled', async () => {
    const { runId } = await start();
    github.onRequest = (r) => (r.path.endsWith('/cancel') ? reply(403, { message: 'Resource not accessible by personal access token' }) : undefined);
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(repo.refs.has(branchOf(runId))).toBe(false);
    github.onRequest = () => {
      throw new TypeError('fetch failed');
    };
    await engine.cancelRun({ repo: 'octo/app', runId });
    github.tokens.clear();
    github.onRequest = null;
    await engine.cancelRun({ repo: 'octo/app', runId });
  });

  it('gives up within seconds when GitHub does not answer', async () => {
    const { runId } = await start();
    const limits: number[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      limits.push(ms);
      return AbortSignal.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    });
    try {
      await engine.cancelRun({ repo: 'octo/app', runId });
    } finally {
      timeout.mockRestore();
    }
    expect(limits[0]).toBeLessThanOrEqual(10_000);
  });

  it('touches nothing for an id that is not one, or in a repository that was taken back', async () => {
    const { runId } = await start();
    const before = github.writes().length;
    await engine.cancelRun({ repo: 'octo/app', runId: '../main' });
    await engine.cancelRun({ repo: 'nowhere', runId });
    rows.get('c1').metadata.github.workspaces = [];
    await engine.cancelRun({ repo: 'octo/app', runId });
    expect(github.writes()).toHaveLength(before);
    expect(repo.refs.has(branchOf(runId))).toBe(true);
  });
});

describe('waiting for a run', () => {
  it('returns as soon as it has finished', async () => {
    const { runId } = await start();
    let looks = 0;
    github.onRequest = (request) => {
      if (request.path.endsWith('/actions/runs') && ++looks === 3) {
        github.setRun(repo, branchOf(runId), { status: 'completed', conclusion: 'success', steps: STEPS, log: LOG });
      }
    };
    expect((await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 60_000 })).status).toBe('passed');
    expect(looks).toBe(3);
  });

  it('returns where it stands when the time is up', async () => {
    const { runId } = await start();
    github.setRun(repo, branchOf(runId), { status: 'in_progress' });
    const run = await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 30_000 });
    expect(run.status).toBe('running');
    expect(clock - START).toBeLessThanOrEqual(30_000);
  });

  it('carries on through a passing fault, and never turns one into an error', async () => {
    const { runId } = await start();
    github.setRun(repo, branchOf(runId), { status: 'in_progress' });
    github.onRequest = () => reply(503, {});
    expect(await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 20_000 })).toMatchObject({ repo: 'octo/app', runId, status: 'queued', connectionId: 'c1' });
    let faults = 4;
    github.onRequest = () => (faults-- > 0 ? reply(503, {}) : undefined);
    expect((await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 20_000 })).status).toBe('running');
  });

  it('stops asking when GitHub says to wait', async () => {
    const { runId } = await start();
    const before = github.seen.length;
    github.onRequest = () => reply(429, { message: 'slow down' }, { 'retry-after': '60' });
    expect((await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 60_000 })).status).toBe('queued');
    expect(github.seen.length - before).toBe(1);
  });

  it('still says what a run it has started runs, and on which code, when GitHub cannot be read', async () => {
    const run = await start({ commands: ['npm ci', 'npm test'], environment: { languages: { node: '22' } } });
    github.onRequest = () => reply(403, { message: 'You have exceeded a secondary rate limit.' }, { 'retry-after': '60' });
    expect(await engine.waitForRun({ repo: 'octo/app', runId: run.runId, maxMs: 60_000 })).toEqual(run);
    expect(run).toMatchObject({ branch: 'main', commands: ['npm ci', 'npm test'], environment: { languages: { node: '22' } }, status: 'queued' });
  });

  it('ends with what is known when the person stops the turn', async () => {
    const { runId } = await start();
    let looks = 0;
    github.onRequest = (request) => {
      if (request.path.endsWith('/actions/runs') && ++looks === 2) stop.abort();
    };
    expect(await engine.waitForRun({ repo: 'octo/app', runId, maxMs: 60_000 })).toMatchObject({ runId, status: 'queued' });
  });

  it('says so when the repository cannot be found', async () => {
    const { runId } = await start();
    github.repos = [];
    github.onRequest = null;
    clock += 31_000;
    expect(await refusalOf(engine.waitForRun({ repo: 'octo/app', runId, maxMs: 5_000 }))).toMatchObject({ problem: 'not_found' });
  });
});
