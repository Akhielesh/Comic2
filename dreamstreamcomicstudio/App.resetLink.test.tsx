// @vitest-environment jsdom
// /?view=auth&mode=reset (a "Reset your password" link in help, an email or the iPhone app) opens the sign-in page on its
// existing reset step. The real App and the real sign-in page, signed out; nothing is sent.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: null, session: null, loading: false, signOut: vi.fn() }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({ projects: [], projectsLoaded: false, libraryState: 'loading', createProject: vi.fn(), updateProject: vi.fn(), deleteProject: vi.fn(), duplicateProject: vi.fn(), getProject: vi.fn(), hydrateProjectAssets: vi.fn(), reloadProjects: vi.fn() })
}));
vi.mock('./services/geminiService', () => ({ checkSystemStatus: vi.fn(), checkSystemDiagnostics: vi.fn() }));
vi.mock('./services/googleSignIn', async (orig) => ({ ...(await orig<object>()), googleSignInAvailable: vi.fn(async () => false) }));
vi.mock('./services/appleSignInStatus', async (orig) => ({ ...(await orig<object>()), appleSignInAvailable: vi.fn(async () => false) }));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true }) }));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('./components/HomePage', () => ({ HomePage: () => <p>The front page</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));

import App from './App';

beforeAll(() => import('./components/AuthPage'), 60_000);
afterEach(cleanup);

const heading = (name: string) => screen.findByRole('heading', { level: 1, name });

describe('the password reset has an address', () => {
  it('opens on the reset step, names the tab, and stays in the address', async () => {
    window.history.replaceState(null, '', '/?view=auth&mode=reset');
    render(<App />);
    await heading('Reset your password');
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toMatch(/^Reset your password/));
    expect(window.location.search).toBe('?view=auth&mode=reset');
    // Back to sign in: the address follows, and so does Forgot password? the other way.
    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }));
    await heading('Welcome back');
    await waitFor(() => expect(window.location.search).toBe('?view=auth'));
    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }));
    await waitFor(() => expect(window.location.search).toBe('?view=auth&mode=reset'));
  });
});
