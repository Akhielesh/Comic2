// @vitest-environment jsdom
// An account sign-in whose answer reaches the app itself: its window was blocked, the page was reloaded meanwhile, or this
// page is the window. The answer leaves the address at once, the sign-in is finished once the person is known, by the tab that
// started it, and the app says how it went.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const world = vi.hoisted(() => ({ user: null as { id: string; email: string; user_metadata: object } | null, loading: true }));
const completeSignIn = vi.hoisted(() => vi.fn());
vi.mock('./services/connectorsApi', async (orig) => ({ ...(await orig<object>()), completeSignIn }));
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: world.user, session: null, loading: world.loading, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./services/supabase', async (orig) => ({ ...(await orig<object>()), getStoredSessionOwnerId: () => world.user?.id ?? null }));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({
    projects: [], projectsLoaded: true, libraryState: 'fresh', createProject: vi.fn(), updateProject: vi.fn(), deleteProject: vi.fn(),
    duplicateProject: vi.fn(), getProject: vi.fn(), hydrateProjectAssets: vi.fn(async () => undefined), reloadProjects: vi.fn()
  })
}));
vi.mock('./services/geminiService', () => ({ checkSystemStatus: vi.fn(async () => ({})), checkSystemDiagnostics: vi.fn() }));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true }) }));
vi.mock('./services/productAccess', async (orig) => ({ ...(await orig<object>()), useProductAccess: () => null }));
vi.mock('./services/db', async (orig) => ({
  ...(await orig<object>()),
  getPrivateProfile: vi.fn(async () => ({ id: 'u1', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => null),
  getProfileFace: vi.fn(async () => null)
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('./components/HomePage', () => ({ HomePage: () => <p>The front page</p> }));
vi.mock('./components/AuthPage', () => ({ AuthPage: () => <p>The sign-in page</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));

import App from './App';
import { openSignIn } from './services/connectorSignIn';
import { keepSecret, newSignInSecret, signInChallenge } from './services/signInSecret';

const GRANT = 'g'.repeat(43);
const USER = { id: 'u1', email: 'reader@example.invalid', user_metadata: {} };
const address = () => window.location.pathname + window.location.search + window.location.hash;

/** This tab left for GitHub itself: its window was blocked. */
const leave = () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  vi.stubGlobal('location', { ...window.location, assign: vi.fn() });
  openSignIn('github').go('https://github.com/login/oauth/authorize');
  vi.unstubAllGlobals();
  open.mockRestore();
};

beforeEach(() => {
  Object.assign(world, { user: null, loading: true });
  localStorage.clear();
  sessionStorage.clear();
  completeSignIn.mockReset().mockResolvedValue({ ok: true, connected: ['github'] });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('coming back from a sign-in', () => {
  it('is finished once the person is known, and never twice', async () => {
    leave();
    window.history.replaceState(null, '', `/?view=terms#connector_grant=${GRANT}`);
    const { rerender } = render(<App />);
    expect(address()).toBe('/?view=terms');
    await act(async () => undefined);
    expect(completeSignIn).not.toHaveBeenCalled();
    Object.assign(world, { user: USER, loading: false });
    rerender(<App />);
    expect(await screen.findByText('GitHub connected')).toBeTruthy();
    expect(completeSignIn).toHaveBeenCalledExactlyOnceWith(GRANT, expect.stringMatching(/^[A-Za-z0-9_-]{43}$/));
    rerender(<App />);
    expect(completeSignIn).toHaveBeenCalledOnce();
  });

  it('is finished once when React sets the app up twice', async () => {
    leave();
    Object.assign(world, { user: USER, loading: false });
    completeSignIn.mockResolvedValue({ ok: false, connected: [], error: 'callback_failed' });
    window.history.replaceState(null, '', `/?view=terms#connector_grant=${GRANT}`);
    render(<React.StrictMode><App /></React.StrictMode>);
    expect(address()).toBe('/?view=terms');
    expect(await screen.findByText('Nothing was connected')).toBeTruthy();
    expect(completeSignIn).toHaveBeenCalledOnce();
  });

  it('is finished and said after the place that opened the window is gone', async () => {
    Object.assign(world, { user: USER, loading: false });
    const popup = { document: { title: '', body: { textContent: '' } }, location: { href: '' }, close: vi.fn(), closed: false };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    render(<App />);
    const attempt = openSignIn('google');
    attempt.go('https://accounts.google.com/o/oauth2');
    attempt.leave();
    completeSignIn.mockResolvedValue({ ok: true, connected: ['gmail'] });
    act(() => void window.dispatchEvent(new MessageEvent('message', { data: { type: 'connector-oauth-result', grant: GRANT }, source: popup as unknown as Window })));
    expect(await screen.findByText('gmail connected')).toBeTruthy();
    expect(completeSignIn).toHaveBeenCalledOnce();
  });

  it('says where to go when this tab did not start it', async () => {
    Object.assign(world, { user: USER, loading: false });
    window.history.replaceState(null, '', `/?view=terms#connector_grant=${GRANT}`);
    render(<App />);
    // The other tabs are asked first.
    expect(await screen.findByText('This tab did not start the sign-in. Connect again from where you started.', {}, { timeout: 4000 })).toBeTruthy();
    expect(address()).toBe('/?view=terms');
    expect(completeSignIn).not.toHaveBeenCalled();
  });

  it('is finished after the page was reloaded, with the answer its window brings', async () => {
    const secret = newSignInSecret();
    keepSecret({ secret, provider: 'github', at: Date.now() });
    const { rerender } = render(<App />);
    const source = { close: vi.fn() };
    const data = { type: 'connector-oauth-result', grant: GRANT, attempt: await signInChallenge(secret) };
    act(() => void window.dispatchEvent(new MessageEvent('message', { data, source: source as unknown as Window })));
    await waitFor(() => expect(source.close).toHaveBeenCalledOnce());
    expect(completeSignIn).not.toHaveBeenCalled();
    Object.assign(world, { user: USER, loading: false });
    rerender(<App />);
    expect(await screen.findByText('GitHub connected')).toBeTruthy();
    expect(completeSignIn).toHaveBeenCalledExactlyOnceWith(GRANT, secret);
  });

  it('as the sign-in window, hands the answer to the page that opened it, closes when it was taken, and else says that it is done', async () => {
    Object.assign(world, { user: USER, loading: false });
    const postMessage = vi.fn();
    const close = vi.spyOn(window, 'close').mockImplementation(() => undefined);
    vi.stubGlobal('opener', { postMessage });
    const attempt = await signInChallenge(newSignInSecret());
    window.history.replaceState(null, '', `/?view=terms#connector_grant=${GRANT}&connector_attempt=${attempt}`);
    render(<App />);
    await waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: 'connector-oauth-result', grant: GRANT, attempt }, window.location.origin));
    for (const [, target] of postMessage.mock.calls) expect(target).not.toBe('*');
    expect(address()).toBe('/?view=terms');
    const tab = new BroadcastChannel('ds.connector-sign-in');
    tab.postMessage({ type: 'taken', attempt });
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    tab.postMessage({ type: 'ended', attempt, words: { connected: true, title: 'GitHub connected' } });
    expect(await screen.findByText('You can close this window.')).toBeTruthy();
    expect(screen.getByText('GitHub connected')).toBeTruthy();
    expect(completeSignIn).not.toHaveBeenCalled();
    tab.close();
  });
});
