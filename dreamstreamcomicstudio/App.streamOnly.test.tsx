// @vitest-environment jsdom
// An account that has only Stream Studio is taken there, except from the pages that need no studio: its studio menu
// lists the Library and Models, and its footer the legal pages. It used to be sent straight back from them.
import React from 'react';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ openLiveApp: vi.fn(async () => undefined), allowed: new Set(['stream_studio']) }));
const USER = { id: 'stream-user', email: 'host@example.invalid', user_metadata: {} };
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: USER, session: null, loading: false, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./services/liveLink', async (orig) => ({ ...(await orig<object>()), openLiveApp: h.openLiveApp }));
vi.mock('./services/productAccess', async (orig) => ({ ...(await orig<object>()), useProductAccess: () => h.allowed }));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({ projects: [], projectsLoaded: true, libraryState: 'fresh', getProject: () => undefined, reloadProjects: vi.fn(), createProject: vi.fn(), updateProject: vi.fn() })
}));
vi.mock('./services/geminiService', () => ({ checkSystemStatus: vi.fn(async () => ({ status: 'ok' })), checkSystemDiagnostics: vi.fn() }));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true }) }));
vi.mock('./services/db', async (orig) => ({
  ...(await orig<object>()),
  getPrivateProfile: vi.fn(async () => ({ id: 'stream-user', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => null),
  getProfileFace: vi.fn(async () => null),
  getPublicProject: vi.fn(() => new Promise(() => undefined))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('./components/HomePage', () => ({ HomePage: () => <p>The front page</p> }));
vi.mock('./components/PublicGallery', () => ({ PublicGallery: () => <p>The Library</p> }));
vi.mock('./components/PrivacyPolicy', () => ({ PrivacyPolicy: () => <p>The privacy page</p> }));
vi.mock('./components/AccountSettings', () => ({ AccountSettings: () => <p>The settings</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));

import App from './App';
import { MARK_ICON } from './shared/brand/icons';

vi.mock('./components/chat/AIChatPlatform', () => ({ AIChatPlatform: () => <p>Chat open</p> }));

beforeEach(() => {
  h.openLiveApp.mockClear();
  h.allowed = new Set(['stream_studio']);
});
afterEach(cleanup);

describe('an account with only Stream Studio', () => {
  it.each([['/?view=gallery', 'The Library'], ['/?view=privacy', 'The privacy page'], ['/?view=settings', 'The settings']])('stays on %s', async (address, words) => {
    window.history.replaceState(null, '', address);
    render(<App />);
    expect(await screen.findByText(words)).toBeInTheDocument();
    expect(h.openLiveApp).not.toHaveBeenCalled();
  });

  it('is not taken away from a comic it was sent to read, while that comic loads', async () => {
    window.history.replaceState(null, '', '/?view=read&id=3f0f5a50-6a0c-4f43-9d0a-2f6d1d0d5c11');
    render(<App />);
    expect(await screen.findByText('Opening project…')).toBeInTheDocument();
    expect(h.openLiveApp).not.toHaveBeenCalled();
  });

  it('is taken to Stream Studio from the front page', async () => {
    window.history.replaceState(null, '', '/');
    render(<App />);
    await waitFor(() => expect(h.openLiveApp).toHaveBeenCalledWith('/live', { replace: true }));
    expect(h.openLiveApp).toHaveBeenCalledTimes(1);
  });
});

describe('an account without the studio it asked for', () => {
  it('sees why, under the same header and studio menu as everywhere', async () => {
    h.allowed = new Set(['comic_studio']);
    const icon = Object.assign(document.createElement('link'), { rel: 'icon', type: 'image/svg+xml' });
    document.head.append(icon);
    window.history.replaceState(null, '', '/?view=chat');
    render(<App />);
    expect(await screen.findByText(/doesn[’']t include Chat Studio/)).toBeInTheDocument();
    expect(screen.queryByText('Chat open')).toBeNull();
    expect(screen.getByRole('button', { name: 'DreamStream Chat Studio, switch studio' })).toBeInTheDocument();
    // The header and the tab wear DreamStream's mark, not that of the studio the account does not have.
    expect(document.querySelector('header [data-mark]')).toHaveAttribute('data-mark', 'main');
    await waitFor(() => expect(document.title).toBe('Chat Studio · DreamStream'));
    expect(icon).toHaveAttribute('href', MARK_ICON.main.svg);
  });
});
