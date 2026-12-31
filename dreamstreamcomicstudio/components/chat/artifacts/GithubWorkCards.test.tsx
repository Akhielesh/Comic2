// The two cards that only show: where the agent works, and one run of the code. Links go to GitHub and nowhere else,
// and nothing here asks the server by itself.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ChatArtifact, GithubRunArtifact, GithubWorkspaceArtifact } from '../../../apiTypes';

const api = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('../../../services/apiClient', async (original) => ({ ...(await original<typeof import('../../../services/apiClient')>()), ...api }));

import { ChatArtifacts } from './ChatArtifacts';
import { GithubRunCard, environmentWords, runLength } from './GithubRunCard';
import { GithubWorkspaceCard } from './GithubWorkspaceCard';
import { DensityProvider } from './kit';
import { githubRunDemo, githubRunningDemo, githubWorkspaceDemo } from '../gallery/githubDemos';

const hrefs = () => screen.queryAllByRole('link').map((a) => a.getAttribute('href') ?? '');
const flush = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); });
};
beforeEach(() => {
  api.post.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('GithubWorkspaceCard', () => {
  it('says where the work is, what changed and what became of it', () => {
    render(<GithubWorkspaceCard data={githubWorkspaceDemo} />);
    const text = document.body.textContent ?? '';
    for (const part of ['octocat/habit-tracker', 'Private', 'dreamstream/skip-a-day', 'from main', '5 files changed', 'Draft', '#12']) expect(text).toContain(part);
    const files = screen.getAllByRole('listitem');
    expect(within(files[0]).getByText('New')).toBeTruthy();
    expect(within(files[4]).getByText('Deleted')).toBeTruthy();
    expect(within(files[1]).getByText('21 lines added, 9 lines removed')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open on GitHub/ }).getAttribute('href')).toBe('https://github.com/octocat/habit-tracker/tree/dreamstream/skip-a-day');
    expect(screen.getByRole('link', { name: /Edit in browser/ }).getAttribute('href')).toBe('https://github.dev/octocat/habit-tracker/tree/dreamstream/skip-a-day');
    expect(screen.getByRole('link', { name: /Run in Codespaces/ }).getAttribute('href')).toBe('https://codespaces.new/octocat/habit-tracker/tree/dreamstream/skip-a-day?quickstart=1');
    for (const a of screen.getAllByRole('link')) expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('keeps a long list short until asked', () => {
    const changes = Array.from({ length: 30 }, (_, i) => ({ path: `src/file-${i}.ts`, status: 'modified' as const }));
    render(<GithubWorkspaceCard data={{ ...githubWorkspaceDemo, changes }} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(8);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30 files' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(30);
    expect(document.body.textContent).not.toContain('+'); // no counts were sent, so none are shown
  });

  it('has a real glance layout', () => {
    render(<DensityProvider value="compact"><GithubWorkspaceCard data={githubWorkspaceDemo} /></DensityProvider>);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('5 files changed')).toBeTruthy();
  });

  it('draws what it has when parts are missing', () => {
    render(<GithubWorkspaceCard data={{ repo: 'octocat/app', branch: 'main', baseBranch: 'main' } as GithubWorkspaceArtifact} />);
    expect(document.body.textContent).not.toContain('from main');
    expect(hrefs()).toHaveLength(3);
  });
});

describe('GithubRunCard', () => {
  it('says how it went, with the output and its page on GitHub', () => {
    render(<GithubRunCard data={{ ...githubRunDemo, htmlUrl: 'https://github.com/octocat/habit-tracker/actions/runs/1' }} />);
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0);
    expect(screen.getByText(/Node 22, PostgreSQL, took 1 min 22 s/)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('region', { name: 'Output of the run' }).textContent).toContain('expected 30 to be 31');
    expect(hrefs()).toEqual(['https://github.com/octocat/habit-tracker/actions/runs/1']);
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });

  it.each(['https://github.com.example.test/x', 'http://github.com/x', 'javascript:alert(1)'])('never links to %s', (htmlUrl) => {
    render(<GithubRunCard data={{ ...githubRunDemo, htmlUrl }} />);
    expect(hrefs()).toEqual([]);
  });

  it('copies the output, and says when the browser does not allow it', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'));
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
    render(<GithubRunCard data={githubRunDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await flush();
    expect(writeText).toHaveBeenCalledWith(githubRunDemo.logTail);
    fireEvent.click(screen.getByRole('button', { name: 'Copied' }));
    await flush();
    expect(screen.getByText(/did not allow copying/)).toBeTruthy();
    vi.unstubAllGlobals();
  });

  it('looks again only when pressed: never on a timer, on focus or by being shown', async () => {
    vi.useFakeTimers();
    api.post.mockResolvedValue({ ok: true, data: { ...githubRunDemo, runId: 'r-9', status: 'passed' } });
    render(<GithubRunCard data={{ ...githubRunningDemo, connectionId: 'c1', runId: 'r-9' }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000); });
    act(() => void window.dispatchEvent(new Event('focus')));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(api.post).not.toHaveBeenCalled();
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await flush();
    expect(api.post).toHaveBeenCalledTimes(1);
    expect(api.post).toHaveBeenCalledWith('/api/connectors/connections/c1/fetch', { resource: 'run', params: { repo: 'octocat/habit-tracker', runId: 'r-9' } });
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });

  it('says it is still going, or why it could not look, and can be pressed again', async () => {
    const data: GithubRunArtifact = { ...githubRunningDemo, connectionId: 'c1', runId: 'r-10' };
    api.post.mockResolvedValueOnce({ ok: true, data }).mockRejectedValueOnce(Object.assign(new Error('boom {}'), { status: 502 }));
    render(<GithubRunCard data={data} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await flush();
    expect(screen.getByText('Still going. Check again in a minute.').getAttribute('role')).toBe('status');
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await flush();
    expect(screen.getByRole('alert').textContent).toBe('The run could not be read. Try again in a moment.');
    expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
  });

  it('is a preview without a connection', async () => {
    render(<GithubRunCard data={githubRunningDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await flush();
    expect(api.post).not.toHaveBeenCalled();
    expect(screen.getByText(/This is a preview/)).toBeTruthy();
  });

  it('says why a run did not start', () => {
    render(<GithubRunCard data={{ repo: 'octocat/app', runId: 'r', branch: 'main', status: 'not_started', commands: [], steps: [], message: 'Actions is switched off for this repository.' }} />);
    expect(screen.getByText('Did not start')).toBeTruthy();
    expect(screen.getByText('Actions is switched off for this repository.')).toBeTruthy();
  });

  it('words for the machine and the time', () => {
    expect(environmentWords()).toBe('');
    expect(environmentWords({ languages: { python: '3.12' }, services: ['redis'] })).toBe('Python 3.12, Redis');
    expect(runLength('2026-01-01T00:00:00Z', '2026-01-01T00:00:42Z')).toBe('42 s');
    expect(runLength('2026-01-01T00:00:00Z', '2026-01-01T00:02:00Z')).toBe('2 min');
    expect(runLength('2026-01-01T00:00:00Z', undefined)).toBe('');
  });
});

describe('several in one answer', () => {
  it('shows one card per repository and branch, with the files of every commit', () => {
    const card = (path: string): ChatArtifact => ({ type: 'github_workspace', data: { ...githubWorkspaceDemo, pull: undefined, changes: [{ path, status: 'added', additions: 1, deletions: 0 }] } });
    render(<ChatArtifacts artifacts={[card('one.ts'), { type: 'github_run', data: githubRunningDemo }, card('two.ts'), { type: 'github_run', data: githubRunDemo }]} />);
    expect(screen.getAllByRole('link', { name: /Open on GitHub/ })).toHaveLength(1);
    expect(screen.getByText('one.ts')).toBeTruthy();
    expect(screen.getByText('two.ts')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull();
  });
});
