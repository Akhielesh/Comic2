// The one way GitHub is linked: the window opens inside the click, its answer is checked with the server, a window that
// closes without one links nothing, and a token is sent once and kept nowhere.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry, ConnectionSummary } from '../../services/connectorsApi';

const api = vi.hoisted(() => ({ fetchCatalog: vi.fn(), fetchConnections: vi.fn(), connectConnector: vi.fn(), completeSignIn: vi.fn(), disconnectConnection: vi.fn() }));
vi.mock('../../services/connectorsApi', () => api);

import { finishSignInReturn, openSignIn } from '../../services/connectorSignIn';
import { keptSecrets, signInChallenge } from '../../services/signInSecret';
import { tellSignInReturned } from '../../services/signInReturns';
import { githubLogin, pickGithubLink, useGithubConnect } from './useGithubConnect';

const entry = { id: 'github', displayName: 'GitHub', authType: 'user_oauth', configured: true, oauthReady: true } as CatalogEntry;
const account = (over: Partial<ConnectionSummary> = {}): ConnectionSummary => ({
  id: 'a', connectorId: 'github', status: 'connected', authType: 'user_oauth', accountIdentifier: '1', accountLabel: 'octocat', grantedScopes: [], lastError: null, lastSyncAt: null, sync: null, ...over
});
const AUTHORIZE = 'https://github.com/login/oauth/authorize?state=s';
const GRANT = 'g'.repeat(43);
const fakePopup = () => ({ document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false });
let popup: ReturnType<typeof fakePopup>;
const answer = (data: Record<string, unknown>) =>
  act(async () => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', ...data }, source: popup as unknown as Window })));

beforeEach(() => {
  sessionStorage.clear();
  api.fetchCatalog.mockReset().mockResolvedValue([entry]);
  api.fetchConnections.mockReset().mockResolvedValue([]);
  api.connectConnector.mockReset().mockResolvedValue({ mode: 'redirect', authorizationUrl: AUTHORIZE });
  api.completeSignIn.mockReset().mockResolvedValue({ ok: true, connected: ['github'] });
  api.disconnectConnection.mockReset().mockResolvedValue(undefined);
  popup = fakePopup();
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const mount = async () => {
  const view = renderHook(() => useGithubConnect());
  await waitFor(() => expect(view.result.current.link.state).not.toBe('checking'));
  return view;
};

describe('the sign-in window', () => {
  it('opens in the click, before the server is asked, and links on its answer', async () => {
    const { result } = await mount();
    let ended!: Promise<ConnectionSummary | null>;
    act(() => {
      ended = result.current.connect();
      expect(window.open).toHaveBeenCalledOnce();
    });
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    expect(result.current.busy).toBe('window');
    expect(api.connectConnector).toHaveBeenCalledWith('github', { browserChallenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    api.fetchConnections.mockResolvedValue([account()]);
    await answer({ grant: GRANT });
    expect(api.completeSignIn).toHaveBeenCalledWith(GRANT, expect.any(String));
    await expect(ended).resolves.toMatchObject({ id: 'a' });
    await waitFor(() => expect(result.current.busy).toBeNull());
    expect(result.current.link).toMatchObject({ state: 'linked', connection: { accountLabel: 'octocat' } });
  });

  it('a refusal on GitHub is said in words', async () => {
    const { result } = await mount();
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    await answer({ error: 'access_denied' });
    await waitFor(() => expect(result.current.error).toBe('Couldn’t connect: you cancelled the consent screen'));
    expect(result.current.link.state).toBe('off');
  });

  it('the server not saying how it ended: an account that is there now is linked, one that was there before is not news', async () => {
    api.completeSignIn.mockRejectedValue(new TypeError('offline'));
    const { result } = await mount();
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    api.fetchConnections.mockResolvedValue([account()]);
    await answer({ grant: GRANT });
    await waitFor(() => expect(result.current.link.state).toBe('linked'));
    expect(result.current.error).toBeNull();
    popup.location.href = '';
    let again!: Promise<ConnectionSummary | null>;
    act(() => void (again = result.current.connect()));
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    await answer({ grant: GRANT });
    await expect(again).resolves.toBeNull();
    await waitFor(() => expect(result.current.error).toBe('Couldn’t connect: DreamStream did not answer — please try again'));
  });

  it('closing the window next to an account that already worked is not a new link', async () => {
    api.fetchConnections.mockResolvedValue([account()]);
    const { result } = await mount();
    let ended!: Promise<ConnectionSummary | null>;
    act(() => {
      ended = result.current.connect();
    });
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    popup.closed = true;
    act(() => void window.dispatchEvent(new Event('focus')));
    await expect(ended).resolves.toBeNull();
    expect(api.completeSignIn).not.toHaveBeenCalled();
  });

  it('a window that only looked closed: the page is free again, and the answer that still comes links the account', async () => {
    const { result } = await mount();
    let ended!: Promise<ConnectionSummary | null>;
    act(() => {
      ended = result.current.connect();
    });
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    popup.closed = true;
    act(() => void window.dispatchEvent(new Event('focus')));
    await expect(ended).resolves.toBeNull();
    await waitFor(() => expect(result.current.busy).toBeNull());
    expect(result.current.error).toBeNull();
    api.fetchConnections.mockResolvedValue([account()]);
    const attempt = api.connectConnector.mock.calls[0][1].browserChallenge;
    await answer({ grant: GRANT, attempt });
    await waitFor(() => expect(result.current.link.state).toBe('linked'));
    expect(await signInChallenge(api.completeSignIn.mock.calls[0][1])).toBe(attempt);
    expect(result.current.busy).toBeNull();
  });

  it('tells the server when the browser refused the window and the whole page goes', async () => {
    const { result } = await mount();
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    await act(async () => void (await result.current.connect()));
    expect(window.location.assign).toHaveBeenCalledWith(AUTHORIZE);
    vi.unstubAllGlobals();
    expect(api.connectConnector).toHaveBeenCalledWith('github', { browserChallenge: expect.any(String), wholePage: true });
    expect(result.current.error).toBeNull();
  });

  it('hears of a sign-in that took the whole page there and back', async () => {
    const { result } = await mount();
    api.fetchConnections.mockResolvedValue([account()]);
    vi.spyOn(window, 'open').mockReturnValue(null);
    vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
    const blocked = openSignIn('github');
    blocked.go(AUTHORIZE);
    vi.unstubAllGlobals();
    await act(async () => void (await finishSignInReturn({ grant: GRANT }, true)));
    await waitFor(() => expect(result.current.link.state).toBe('linked'));
  });

  it('stops waiting when asked, and leaves the window to the person when its place goes away: what is finished there links the account', async () => {
    const { result, unmount } = await mount();
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current.busy).toBeNull());
    expect(popup.close).toHaveBeenCalled();
    popup.close.mockClear();
    popup.location.href = '';
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    unmount();
    expect(popup.close).not.toHaveBeenCalled();
    expect(keptSecrets()).toHaveLength(1);
    await answer({ grant: GRANT });
    await waitFor(() => expect(api.completeSignIn).toHaveBeenCalledOnce());
    expect(keptSecrets()).toEqual([]);
  });

  it('a copy of this tab finished it: the account that works is taken as it is, and without one that is no failure either', async () => {
    // The Web Locks of a browser in which the copy came first.
    const request = async (_name: string, ...rest: unknown[]) => (rest.at(-1) as (lock: unknown) => unknown)(rest.length > 1 ? null : {});
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: { request } }));
    try {
      api.fetchConnections.mockResolvedValue([account()]);
      const { result } = await mount();
      const signIn = async () => {
        popup.location.href = '';
        let ended!: Promise<ConnectionSummary | null>;
        act(() => void (ended = result.current.connect()));
        await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
        await answer({ grant: GRANT });
        return ended;
      };
      await expect(signIn()).resolves.toMatchObject({ id: 'a' });
      await waitFor(() => expect(result.current).toMatchObject({ busy: null, error: null, notice: null, link: { state: 'linked' } }));
      api.fetchConnections.mockResolvedValue([]);
      await expect(signIn()).resolves.toBeNull();
      await waitFor(() => expect(result.current).toMatchObject({ busy: null, error: null, notice: 'Another tab has finished this sign-in and says how it went.' }));
      expect(api.completeSignIn).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says that a cancelled sign-in connected nothing, also while the server has not given the address yet', async () => {
    const { result } = await mount();
    const cancelled = 'Sign-in cancelled. Nothing was connected.';
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current).toMatchObject({ busy: null, error: null, notice: cancelled }));
    api.connectConnector.mockReturnValue(new Promise(() => undefined));
    act(() => void result.current.connect());
    await waitFor(() => expect(api.connectConnector).toHaveBeenCalledTimes(2));
    expect(result.current).toMatchObject({ busy: 'window', notice: null });
    act(() => result.current.cancel());
    await waitFor(() => expect(result.current).toMatchObject({ busy: null, error: null, notice: cancelled }));
  });

  it('is free again after five minutes and says that the window can still be finished; what is finished there links the account', async () => {
    const { result } = await mount();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)));
    vi.useRealTimers();
    expect(result.current).toMatchObject({ busy: null, error: null, notice: expect.stringContaining('You can still finish in the window that opened') });
    expect(popup.close).not.toHaveBeenCalled();
    act(() => tellSignInReturned({ provider: 'google', linked: true }));
    expect(result.current.notice).toContain('You can still finish');
    api.fetchConnections.mockResolvedValue([account()]);
    await answer({ grant: GRANT });
    await waitFor(() => expect(result.current).toMatchObject({ link: { state: 'linked' }, notice: null }));
  });

  it('no longer says that the window can be finished once the person has refused in it', async () => {
    const { result } = await mount();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    act(() => void result.current.connect());
    await waitFor(() => expect(popup.location.href).toBe(AUTHORIZE));
    await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)));
    vi.useRealTimers();
    expect(result.current.notice).toContain('You can still finish');
    await answer({ error: 'access_denied' });
    await waitFor(() => expect(result.current).toMatchObject({ link: { state: 'off' }, busy: null, notice: null }));
    expect(api.completeSignIn).not.toHaveBeenCalled();
  });

  it('never opens an address that is not GitHub’s', async () => {
    api.connectConnector.mockResolvedValue({ mode: 'redirect', authorizationUrl: 'https://github.example.test/login' });
    const { result } = await mount();
    await act(async () => void (await result.current.connect()));
    expect(popup.location.href).toBe('');
    expect(result.current.error).toBe('Could not open the GitHub sign-in page.');
  });
});

describe('a token', () => {
  it('is sent once and kept nowhere', async () => {
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: account() });
    const { result } = await mount();
    await act(async () => void (await Promise.all([result.current.connectWithToken('sample-token'), result.current.connectWithToken('sample-token')])));
    expect(api.connectConnector).toHaveBeenCalledTimes(1);
    expect(api.connectConnector).toHaveBeenCalledWith('github', { apiKey: 'sample-token' });
    expect(window.open).not.toHaveBeenCalled();
    expect(JSON.stringify(result.current)).not.toContain('sample-token');
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('sample-token');
  });
});

describe('who is linked', () => {
  it('knows a server without GitHub, one that cannot be asked, and one whose window is not set up', async () => {
    api.fetchCatalog.mockResolvedValue([]);
    expect((await mount()).result.current.link.state).toBe('unavailable');
    api.fetchCatalog.mockRejectedValue(new Error('x'));
    expect((await mount()).result.current.link.state).toBe('unknown');
    api.fetchCatalog.mockResolvedValue([{ ...entry, oauthReady: false }]);
    expect((await mount()).result.current.oauthReady).toBe(false);
  });

  it('every place on the page hears a link and an unlink', async () => {
    const one = await mount();
    const two = await mount();
    api.connectConnector.mockResolvedValue({ mode: 'completed', connection: account() });
    api.fetchConnections.mockResolvedValue([account()]);
    await act(async () => void (await one.result.current.connectWithToken('t')));
    await waitFor(() => expect(two.result.current.link.state).toBe('linked'));
    api.fetchConnections.mockResolvedValue([]);
    await act(async () => void (await two.result.current.disconnect('a')));
    expect(api.disconnectConnection).toHaveBeenCalledWith('a');
    await waitFor(() => expect(one.result.current.link.state).toBe('off'));
  });

  it('picks the account that works, the new one before the old one, and else the one to sign in to again', () => {
    const expired = account({ id: 'old', status: 'expired' });
    expect(pickGithubLink([account({ connectorId: 'gmail' })])).toEqual({ state: 'off' });
    expect(pickGithubLink([expired])).toEqual({ state: 'expired', connection: expired });
    expect(pickGithubLink([expired, account()])).toMatchObject({ state: 'linked', connection: { id: 'a' } });
    expect(pickGithubLink([account(), account({ id: 'b' })], new Set(['a']))).toMatchObject({ connection: { id: 'b' } });
  });

  it('of two accounts that work, the one linked last, however they are listed', () => {
    const [first, last] = [account({ id: 'first', linkedAt: '2026-03-01T10:00:00.000Z' }), account({ id: 'last', linkedAt: '2026-03-02T10:00:00.000Z' })];
    for (const list of [[first, last], [last, first]]) expect(pickGithubLink(list)).toMatchObject({ connection: { id: 'last' } });
    expect(pickGithubLink([first, { ...last, status: 'expired' }])).toMatchObject({ state: 'linked', connection: { id: 'first' } });
  });

  it('names an account by its login, not by the name it shows', () => {
    expect(githubLogin(account({ accountIdentifier: 'octocat', accountLabel: 'Mona Lisa' }))).toBe('octocat');
    expect(githubLogin(account({ accountIdentifier: '', accountLabel: 'octocat' }))).toBe('octocat');
  });

  it('asks for nothing when it is switched off', async () => {
    const { result } = renderHook(() => useGithubConnect({ enabled: false }));
    await act(async () => void (await result.current.connect()));
    expect(window.open).not.toHaveBeenCalled();
    expect(api.fetchConnections).not.toHaveBeenCalled();
  });
});
