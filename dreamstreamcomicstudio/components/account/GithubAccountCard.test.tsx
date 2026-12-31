import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry, ConnectionSummary } from '../../services/connectorsApi';

const api = vi.hoisted(() => ({ fetchCatalog: vi.fn(), fetchConnections: vi.fn(), connectConnector: vi.fn(), disconnectConnection: vi.fn() }));
vi.mock('../../services/connectorsApi', () => api);
const github = vi.hoisted(() => ({ fetchGithubWorkspaces: vi.fn(), revokeGithubWorkspace: vi.fn() }));
vi.mock('../../services/githubApi', () => github);

/** The network of the parts that are loaded when the card is opened. */
const network = vi.hoisted(() => ({ gone: false, asked: 0 }));
vi.mock('../../services/lazyImportWithRetry', async (orig) => {
  const real = await orig<typeof import('../../services/lazyImportWithRetry')>();
  const over = (importer: () => Promise<{ default: React.ComponentType }>) => () => {
    network.asked += 1;
    return network.gone ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : importer();
  };
  return { ...real, lazyImportWithRetry: (importer: () => Promise<{ default: React.ComponentType }>) => real.lazyImportWithRetry(over(importer)) };
});

import { noteViewShown } from '../../services/lazyImportWithRetry';
import { GithubAccountCard } from './GithubAccountCard';

const entry = { id: 'github', displayName: 'GitHub', authType: 'user_oauth', configured: true, oauthReady: true } as CatalogEntry;
const octocat = { id: 'gh-1', connectorId: 'github', status: 'connected', authType: 'user_oauth', accountIdentifier: 'octocat', accountLabel: 'Mona Lisa' } as ConnectionSummary;

beforeEach(() => {
  vi.resetAllMocks();
  api.fetchCatalog.mockResolvedValue([entry]);
  api.fetchConnections.mockResolvedValue([]);
  github.fetchGithubWorkspaces.mockResolvedValue([]);
});
afterEach(cleanup);

describe('GitHub on the account page', () => {
  it('links with a token, then says who is connected', async () => {
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: octocat });
    render(<GithubAccountCard />);
    await screen.findByText(/Build in your own repositories/);
    const toggle = screen.getByRole('button', { name: 'Connect' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    fireEvent.click(await screen.findByRole('button', { name: 'Use a token instead' }));
    fireEvent.change(screen.getByLabelText('GitHub token'), { target: { value: 'sample-token' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect with this token' }));
    expect(await screen.findByText('Connected as octocat')).toBeTruthy();
    expect(await screen.findByText(/No repositories allowed yet/)).toBeTruthy();
  });

  it('manages: lists what is allowed, and disconnects only after a question', async () => {
    api.fetchConnections.mockResolvedValue([octocat]);
    github.fetchGithubWorkspaces.mockResolvedValue([{ repoId: 1, repo: 'octocat/notes', createdHere: false, grantedAt: '2026-11-04T10:00:00Z' }]);
    render(<GithubAccountCard />);
    await screen.findByText('Connected as octocat');
    fireEvent.click(screen.getByRole('button', { name: 'Manage' }));
    expect(await screen.findByRole('button', { name: 'Remove octocat/notes' })).toBeTruthy();
    // Removing one takes back changing and running. Reading comes with the link, and the list says so.
    expect(screen.getByText('Repositories the agent may change and run')).toBeTruthy();
    expect(screen.getByText('Remove one, and the agent can only read it, like every other repository this account can see.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect GitHub' }));
    const ask = await screen.findByRole('alertdialog');
    expect(ask.textContent).toContain('Nothing on GitHub changes');
    expect(api.disconnectConnection).not.toHaveBeenCalled();
    api.fetchConnections.mockResolvedValue([]);
    fireEvent.click(within(ask).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(api.disconnectConnection).toHaveBeenCalledWith('gh-1'));
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
  });

  it('an account GitHub no longer accepts asks to connect again', async () => {
    api.fetchConnections.mockResolvedValue([{ ...octocat, status: 'expired' }]);
    render(<GithubAccountCard />);
    expect(await screen.findByText(/no longer accepts the saved sign-in/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy();
    expect(github.fetchGithubWorkspaces).not.toHaveBeenCalled();
  });

  it('keeps a part that did not load inside the card, with a way to try again', async () => {
    noteViewShown();
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    Object.assign(network, { gone: true, asked: 0 });
    render(<><input aria-label="Name" defaultValue="Not saved yet" /><GithubAccountCard /></>);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }));
    expect((await screen.findByRole('alert', {}, { timeout: 4000 })).textContent).toContain('This part did not load');
    expect(network.asked).toBe(2); // one more time on its own
    expect(screen.getByLabelText<HTMLInputElement>('Name').value).toBe('Not saved yet');
    expect(screen.getByText('Linked accounts')).toBeTruthy();
    network.gone = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Connect GitHub' })).toBeTruthy();
    quiet.mockRestore();
  });

  it('is not there on a server without GitHub, and offers to look again when nobody answered', async () => {
    api.fetchCatalog.mockResolvedValue([]);
    const { container } = render(<GithubAccountCard />);
    await waitFor(() => expect(container.textContent).toBe(''));
    cleanup();
    api.fetchCatalog.mockRejectedValueOnce(new Error('x')).mockResolvedValue([entry]);
    render(<GithubAccountCard />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
  });
});
