import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectorsPage } from './ConnectorsPage';
import type { CatalogEntry, ConnectionSummary } from '../../services/connectorsApi';

const api = vi.hoisted(() => ({
  fetchCatalog: vi.fn(),
  fetchConnections: vi.fn(),
  connectConnector: vi.fn(),
  connectGoogleServices: vi.fn(),
  completeSignIn: vi.fn(),
  syncConnection: vi.fn(),
  disconnectConnection: vi.fn()
}));
vi.mock('../../services/connectorsApi', () => api);
const github = vi.hoisted(() => ({ fetchGithubWorkspaces: vi.fn(), revokeGithubWorkspace: vi.fn() }));
vi.mock('../../services/githubApi', () => github);

import { finishSignInReturn } from '../../services/connectorSignIn';
import { keptSecrets } from '../../services/signInSecret';

const gmail: CatalogEntry = {
  id: 'gmail',
  displayName: 'Gmail',
  description: 'Search email',
  icon: 'Mail',
  category: 'google_workspace',
  authType: 'user_oauth',
  providerGroup: 'google',
  requiredScopes: [],
  capabilities: { searchable: true, syncable: true, realtime: false, apiKeyBased: false },
  userProvidesKey: false,
  configured: true
};
const maps: CatalogEntry = {
  ...gmail,
  id: 'google_maps',
  displayName: 'Google Maps',
  description: 'Find places',
  authType: 'api_key',
  providerGroup: undefined,
  userProvidesKey: true
};

const githubEntry: CatalogEntry = {
  ...gmail,
  id: 'github',
  displayName: 'GitHub',
  description: 'Work in your repositories',
  icon: 'Github',
  category: 'developer',
  providerGroup: undefined,
  capabilities: { searchable: false, syncable: false, realtime: false, apiKeyBased: false },
  userProvidesKey: true,
  oauthReady: true
};
const octocat: ConnectionSummary = {
  id: 'gh-1',
  connectorId: 'github',
  status: 'connected',
  authType: 'user_oauth',
  accountIdentifier: '583231',
  accountLabel: 'octocat',
  grantedScopes: ['repo'],
  lastError: null,
  lastSyncAt: null,
  sync: null
};
const grant = (repoId: number, repo: string) => ({ repoId, repo, createdHere: repoId === 1, grantedAt: '2026-11-04T10:00:00Z' });

beforeEach(() => {
  vi.resetAllMocks();
  api.fetchCatalog.mockResolvedValue([gmail, maps]);
  api.fetchConnections.mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Connector settings', () => {
  it('opens the consent popup during the click and only handles results from that window', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    let finish!: (value: { authorizationUrl: string }) => void;
    api.connectGoogleServices.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));

    render(<ConnectorsPage embedded />);
    await screen.findByText('Add a connection');
    fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Connect 1' }));
    expect(open).toHaveBeenCalledOnce();
    expect(popup.document.body.textContent).toBe('Opening Google…');
    expect(popup.location.href).toBe('');
    await waitFor(() => expect(api.connectGoogleServices).toHaveBeenCalledWith(['gmail'], { browserChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) }));

    await act(async () => { finish({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' }); });
    expect(popup.location.href).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    api.completeSignIn.mockResolvedValue({ ok: true, connected: ['gmail'] });
    const data = { type: 'connector-oauth-result', grant: 'g'.repeat(43) };
    act(() => window.dispatchEvent(new MessageEvent('message', { data, source: window })));
    expect(popup.close).not.toHaveBeenCalled();
    await act(async () => window.dispatchEvent(new MessageEvent('message', { data, source: popup as unknown as Window })));
    expect(popup.close).toHaveBeenCalledOnce();
    expect(api.fetchConnections).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('gmail connected')).toBeTruthy();
  });

  it('says so when Google allowed some services and not others, and reads again what is connected', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    api.connectGoogleServices.mockResolvedValue({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' });
    api.completeSignIn.mockResolvedValue({ ok: true, connected: ['gmail'], error: 'missing_permissions' });
    render(<ConnectorsPage embedded />);
    await screen.findByText('Add a connection');
    fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[0]);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Connect 1' }));
    await waitFor(() => expect(popup.location.href).toContain('accounts.google.com'));
    await act(async () => window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: 'g'.repeat(43) }, source: popup as unknown as Window })));
    expect(await screen.findByText(/Google didn’t grant all the requested permissions/)).toBeTruthy();
    expect(api.fetchConnections).toHaveBeenCalledTimes(2);
  });

  describe('while the person is at Google', () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const atGoogle = async () => {
      sessionStorage.clear();
      popup.location.href = '';
      vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
      api.connectGoogleServices.mockResolvedValue({ authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth' });
      const page = render(<ConnectorsPage embedded />);
      await screen.findByText('Add a connection');
      fireEvent.click(screen.getAllByRole('button', { name: 'Connect' })[0]);
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Connect 1' }));
      await waitFor(() => expect(popup.location.href).toContain('accounts.google.com'));
      return page;
    };
    const finished = () => act(async () => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: 'g'.repeat(43) }, source: popup as unknown as Window })));

    it('gives up after three minutes in words that stay, and leaves the window open; what is finished there is shown', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await atGoogle();
        await act(async () => void (await vi.advanceTimersByTimeAsync(3 * 60_000)));
        const words = /This page has stopped waiting for Google. You can still finish in the window that opened/;
        await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
        expect(screen.getByText(words)).toBeTruthy();
        expect(popup.close).not.toHaveBeenCalled();
        api.completeSignIn.mockResolvedValue({ ok: true, connected: ['gmail'] });
        api.fetchConnections.mockResolvedValue([{ ...octocat, id: 'gm-1', connectorId: 'gmail', accountLabel: 'reader@example.invalid' }]);
        await finished();
        expect(await screen.findByText('reader@example.invalid')).toBeTruthy();
        expect(screen.queryByText(words)).toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it('no longer says that the window can be finished once the person has refused in it', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
      try {
        await atGoogle();
        await act(async () => void (await vi.advanceTimersByTimeAsync(3 * 60_000)));
        expect(screen.getByText(/You can still finish in the window that opened/)).toBeTruthy();
        await act(async () => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', error: 'access_denied' }, source: popup as unknown as Window })));
        await waitFor(() => expect(screen.queryByText(/You can still finish in the window that opened/)).toBeNull());
        expect(api.completeSignIn).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });

    it('says that another tab has finished it when a copy of this one came first, and shows what is connected now', async () => {
      const request = async (_name: string, ...rest: unknown[]) => (rest.at(-1) as (lock: unknown) => unknown)(rest.length > 1 ? null : {});
      vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
      try {
        await atGoogle();
        api.fetchConnections.mockResolvedValue([{ ...octocat, id: 'gm-1', connectorId: 'gmail', accountLabel: 'reader@example.invalid' }]);
        await finished();
        expect(await screen.findByText('Another tab has finished this sign-in and says how it went.')).toBeTruthy();
        expect(screen.getByText('reader@example.invalid')).toBeTruthy();
        expect(screen.queryByText(/Couldn't connect/)).toBeNull();
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('leaves the window and its secret alone when the settings are closed', async () => {
      const page = await atGoogle();
      page.unmount();
      expect(popup.close).not.toHaveBeenCalled();
      expect(keptSecrets()).toHaveLength(1);
    });

    it('goes by the list of connections when the server did not say how it ended', async () => {
      await atGoogle();
      api.completeSignIn.mockRejectedValue(new TypeError('offline'));
      api.fetchConnections.mockResolvedValue([{ ...octocat, id: 'gm-1', connectorId: 'gmail', accountLabel: 'reader@example.invalid' }]);
      await finished();
      expect(await screen.findByText('gmail connected')).toBeTruthy();
      expect(screen.queryByText(/Couldn't connect/)).toBeNull();
    });
  });

  it('lets a user replace an expired Maps key from its Reconnect button', async () => {
    const expired: ConnectionSummary = {
      id: 'maps-connection',
      connectorId: maps.id,
      status: 'expired',
      authType: 'api_key',
      accountIdentifier: 'maps',
      accountLabel: 'Maps for work',
      grantedScopes: [],
      lastError: null,
      lastSyncAt: null,
      sync: null
    };
    api.fetchConnections.mockResolvedValue([expired]);
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: { ...expired, status: 'connected' } });
    render(<ConnectorsPage embedded />);

    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }));
    const dialog = screen.getByRole('dialog', { name: 'Connect Google Maps' });
    expect(api.connectConnector).not.toHaveBeenCalled();
    fireEvent.change(within(dialog).getByLabelText('API key'), { target: { value: 'sample-map-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save & connect' }));
    await waitFor(() => expect(api.connectConnector).toHaveBeenCalledWith('google_maps', { apiKey: 'sample-map-key' }));
  });
});

describe('GitHub in Connector settings', () => {
  beforeEach(() => {
    api.fetchCatalog.mockResolvedValue([gmail, githubEntry]);
    github.fetchGithubWorkspaces.mockResolvedValue([]);
  });
  const openDialog = async (): Promise<HTMLElement> => {
    render(<ConnectorsPage embedded />);
    await screen.findByText('Add a connection');
    const row = screen.getAllByRole('button', { name: /^(Connect|Add another)$/ });
    fireEvent.click(row[row.length - 1]);
    return screen.getByRole('dialog', { name: 'Connect GitHub' });
  };

  it('closes its dialog and shows the account when a sign-in it no longer waits for ends well', async () => {
    await openDialog();
    api.fetchConnections.mockResolvedValue([octocat]);
    api.completeSignIn.mockResolvedValue({ ok: true, connected: ['github'] });
    await act(async () => void (await finishSignInReturn({ grant: 'g'.repeat(43), mine: { secret: 's'.repeat(43), provider: 'github', at: Date.now() } }, true)));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('octocat')).toBeTruthy();
  });

  it('keeps its dialog and the window it waits for when a Google sign-in ends meanwhile, or a GitHub one ends in a refusal', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    api.connectConnector.mockResolvedValue({ mode: 'redirect', authorizationUrl: 'https://github.com/login/oauth/authorize' });
    api.completeSignIn.mockResolvedValue({ ok: true, connected: ['gmail'] });
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect GitHub' }));
    await waitFor(() => expect(popup.location.href).toBe('https://github.com/login/oauth/authorize'));
    api.fetchConnections.mockResolvedValue([{ ...octocat, id: 'gm-1', connectorId: 'gmail', accountLabel: 'reader@example.invalid' }]);
    const late = (provider: 'google' | 'github') => ({ secret: 's'.repeat(43), provider, at: Date.now() });
    await act(async () => void (await finishSignInReturn({ grant: 'g'.repeat(43), mine: late('google') }, true)));
    expect(await screen.findByText('reader@example.invalid')).toBeTruthy();
    await act(async () => void (await finishSignInReturn({ error: 'access_denied', mine: late('github') }, true)));
    expect(screen.getByRole('dialog', { name: 'Connect GitHub' })).toBe(dialog);
    expect(within(dialog).getByText('Finish signing in to GitHub in the window that opened.')).toBeTruthy();
    expect(popup.close).not.toHaveBeenCalled();
    expect(keptSecrets()).toHaveLength(1);
  });

  it('connects through its own dialog: the window only opens from the button in it', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    api.connectConnector.mockResolvedValue({ mode: 'redirect', authorizationUrl: 'https://github.com/login/oauth/authorize' });
    const dialog = await openDialog();
    expect(open).not.toHaveBeenCalled();
    expect(dialog.textContent).not.toContain('Google');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect GitHub' }));
    expect(open).toHaveBeenCalledOnce();
    await waitFor(() => expect(popup.location.href).toBe('https://github.com/login/oauth/authorize'));
    api.fetchConnections.mockResolvedValue([octocat]);
    api.completeSignIn.mockResolvedValue({ ok: true, connected: ['github'] });
    await act(async () => window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: 'g'.repeat(43) }, source: popup as unknown as Window })));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText('octocat')).toBeTruthy();
  });

  it('stays while the sign-in window is open: only "Stop waiting" closes that one, and says so', async () => {
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    api.connectConnector.mockResolvedValue({ mode: 'redirect', authorizationUrl: 'https://github.com/login/oauth/authorize' });
    const under = vi.fn();
    document.addEventListener('keydown', under);
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect GitHub' }));
    await waitFor(() => expect(popup.location.href).toBe('https://github.com/login/oauth/authorize'));
    fireEvent.mouseDown(dialog);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    // Escape does not reach what the dialog stands on either.
    expect(under).not.toHaveBeenCalled();
    document.removeEventListener('keydown', under);
    for (const name of ['Close', 'Cancel']) expect(within(dialog).getByRole<HTMLButtonElement>('button', { name }).disabled).toBe(true);
    expect(popup.close).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop waiting' }));
    expect(popup.close).toHaveBeenCalledOnce();
    expect(await within(dialog).findByText('Sign-in cancelled. Nothing was connected.')).toBeTruthy();
    fireEvent.mouseDown(dialog);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('works with a token before the sign-in window is set up', async () => {
    api.fetchCatalog.mockResolvedValue([gmail, { ...githubEntry, oauthReady: false }]);
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: octocat });
    const open = vi.spyOn(window, 'open');
    const dialog = await openDialog();
    expect(within(dialog).queryByRole('button', { name: 'Connect GitHub' })).toBeNull();
    fireEvent.change(within(dialog).getByLabelText('GitHub token'), { target: { value: 'sample-token' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Connect with this token' }));
    await waitFor(() => expect(api.connectConnector).toHaveBeenCalledWith('github', { apiKey: 'sample-token' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(open).not.toHaveBeenCalled();
  });

  it('says nothing about syncing, and takes a repository back', async () => {
    api.fetchConnections.mockResolvedValue([octocat]);
    github.fetchGithubWorkspaces.mockResolvedValue([grant(1, 'octocat/habit-tracker'), grant(2, 'octocat/notes')]);
    github.revokeGithubWorkspace.mockResolvedValue([grant(2, 'octocat/notes')]);
    render(<ConnectorsPage embedded />);
    const link = await screen.findByRole('link', { name: /octocat\/habit-tracker/ });
    expect(link.getAttribute('href')).toBe('https://github.com/octocat/habit-tracker');
    expect(screen.queryByText(/not synced yet/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove octocat/habit-tracker' }));
    await waitFor(() => expect(screen.queryByText(/habit-tracker/)).toBeNull());
    expect(github.revokeGithubWorkspace).toHaveBeenCalledWith('gh-1', 1);
    expect(screen.getByRole('link', { name: /octocat\/notes/ })).toBeTruthy();
  });

  it('a repository that could not be removed stays listed, with the reason', async () => {
    api.fetchConnections.mockResolvedValue([octocat]);
    github.fetchGithubWorkspaces.mockRejectedValueOnce(new Error('x')).mockResolvedValue([grant(2, 'octocat/notes')]);
    github.revokeGithubWorkspace.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    render(<ConnectorsPage embedded />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove octocat/notes' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That did not go through. Try again in a moment.');
    expect(screen.getByRole('link', { name: /octocat\/notes/ })).toBeTruthy();
  });

  it('an expired account reconnects in the dialog, and lists no repositories meanwhile', async () => {
    api.fetchConnections.mockResolvedValue([{ ...octocat, status: 'expired', lastError: 'Authorization is no longer valid — please reconnect.' }]);
    const open = vi.spyOn(window, 'open');
    render(<ConnectorsPage embedded />);
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect' }));
    expect(screen.getByRole('dialog', { name: 'Connect GitHub' })).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    expect(github.fetchGithubWorkspaces).not.toHaveBeenCalled();
  });

  it('disconnecting says what is forgotten, not that synced data goes', async () => {
    api.fetchConnections.mockResolvedValue([octocat]);
    api.disconnectConnection.mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ConnectorsPage embedded />);
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
    expect(confirm.mock.calls[0][0]).toBe('Disconnect octocat? DreamStream forgets this sign-in and the repositories you allowed. Nothing on GitHub changes.');
    await waitFor(() => expect(api.disconnectConnection).toHaveBeenCalledWith('gh-1'));
  });
});
