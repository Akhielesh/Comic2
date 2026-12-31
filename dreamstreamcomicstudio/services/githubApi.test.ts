import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GithubRunArtifact } from '../shared/github';

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('./apiClient', () => api);

import { approvalOutcome, approveGithubAction, checkGithubRun, fetchGithubRun, fetchGithubWorkspaces, latestGithubRun, revokeGithubWorkspace, subscribeGithubRuns } from './githubApi';

beforeEach(() => {
  api.post.mockReset();
});

describe('the GitHub endpoints', () => {
  it('approves with the request exactly as it was shown', async () => {
    const result = { kind: 'allow_repo', repo: 'a/b', htmlUrl: 'https://github.com/a/b' };
    api.post.mockResolvedValue({ ok: true, data: result });
    const request = { kind: 'allow_repo', repo: 'a/b' } as const;
    await expect(approveGithubAction('c 1', request)).resolves.toEqual(result);
    expect(api.post).toHaveBeenCalledWith('/api/connectors/connections/c%201/mutate', { action: 'approve', params: { request } });
  });

  it('takes a repository back and reads what is left', async () => {
    api.post.mockResolvedValue({ ok: true, data: { workspaces: [] } });
    await expect(revokeGithubWorkspace('c1', 7)).resolves.toEqual([]);
    expect(api.post).toHaveBeenLastCalledWith('/api/connectors/connections/c1/mutate', { action: 'revoke_workspace', params: { repoId: 7 } });
    await fetchGithubWorkspaces('c1');
    expect(api.post).toHaveBeenLastCalledWith('/api/connectors/connections/c1/fetch', { resource: 'workspaces', params: {} });
  });

  it('asks for a run by its repository and id only', async () => {
    api.post.mockResolvedValue({ ok: true, data: {} });
    await fetchGithubRun('c1', { repo: 'a/b', runId: 'r1', branch: 'x' } as GithubRunArtifact);
    expect(api.post).toHaveBeenCalledWith('/api/connectors/connections/c1/fetch', { resource: 'run', params: { repo: 'a/b', runId: 'r1' } });
  });

  it('never repeats an approval by itself', async () => {
    api.post.mockRejectedValue(Object.assign(new Error('x'), { status: 0 }));
    await expect(approveGithubAction('c1', { kind: 'allow_repo', repo: 'a/b' })).rejects.toThrow();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post.mock.calls[0][2]).toBeUndefined(); // no retry option
  });
});

describe('approvalOutcome', () => {
  it.each([[0, 'lost'], [408, 'lost'], [500, 'lost'], [502, 'lost'], [504, 'lost'], [400, 'refused'], [401, 'refused'], [404, 'refused'], [409, 'refused'], [422, 'refused'], [429, 'refused']])('%i is %s', (status, outcome) => {
    expect(approvalOutcome(Object.assign(new Error('x'), { status }))).toBe(outcome);
  });
  it('an answer that could not be read may still have been a yes', () => {
    expect(approvalOutcome(new SyntaxError('bad json'))).toBe('lost');
  });
});

describe('a run read again', () => {
  const run: GithubRunArtifact = { connectionId: 'c1', repo: 'a/b', runId: 'r1', branch: 'dreamstream/x', status: 'running', commands: ['npm test'], steps: [], density: 'compact' };

  it('is the same for every copy of its card, and keeps its connection', async () => {
    expect(latestGithubRun(run)).toBe(run);
    const heard = vi.fn();
    const off = subscribeGithubRuns(heard);
    api.post.mockResolvedValue({ ok: true, data: { repo: 'a/b', runId: 'r1', branch: 'dreamstream/x', status: 'passed', commands: ['npm test'], steps: [] } });
    await checkGithubRun(run);
    off();
    expect(heard).toHaveBeenCalledOnce();
    expect(latestGithubRun({ ...run })).toMatchObject({ status: 'passed', connectionId: 'c1', density: 'compact' });
    // A copy that already knows how it ended is not replaced by an older look.
    const finished = { ...run, status: 'failed' as const };
    expect(latestGithubRun(finished)).toBe(finished);
  });

  it('asks nothing without a connection', async () => {
    await checkGithubRun({ ...run, connectionId: undefined });
    expect(api.post).not.toHaveBeenCalled();
  });
});
