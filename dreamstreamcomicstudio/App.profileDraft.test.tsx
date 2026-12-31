// @vitest-environment jsdom
// Settings › Profile keeps what was typed for the visit (components/account/profileDraft.ts): the real App with the real
// Settings, through the studio menu and the browser's Back, a sign-out and another account. The form's own rules are in
// components/AccountSettings.draft.test.tsx.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type Person = { id: string; email: string; user_metadata: object };
const world = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: world.user, session: null, loading: false, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({
    projects: [],
    projectsLoaded: true,
    libraryState: 'fresh',
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    duplicateProject: vi.fn(),
    getProject: () => undefined,
    hydrateProjectAssets: vi.fn(),
    reloadProjects: vi.fn()
  })
}));
vi.mock('./services/geminiService', () => ({ checkSystemStatus: vi.fn(), checkSystemDiagnostics: vi.fn() }));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true }) }));
vi.mock('./services/productAccess', async (orig) => ({ ...(await orig<object>()), useProductAccess: () => null }));
vi.mock('./services/studioAccessApi', async (orig) => ({ ...(await orig<object>()), fetchAccountAccess: vi.fn(async () => null) }));
vi.mock('./services/db', async (orig) => ({
  ...(await orig<object>()),
  getPrivateProfile: vi.fn(async (id: string) => ({ id, dob: '1990-01-01', phone_number: '', first_name: 'Saved', last_name: id })),
  getUserProfile: vi.fn(async (id: string) => ({ id, username: `user_${id}`, avatar_url: '' })),
  getProfileFace: vi.fn(async () => null)
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('./components/HomePage', () => ({ HomePage: () => <p>The front page</p> }));
vi.mock('./components/AuthPage', () => ({ AuthPage: () => <p>The sign-in page</p> }));
vi.mock('./components/chat/AIChatPlatform', () => ({ AIChatPlatform: () => <p>Chat open</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));
vi.mock('./components/feedback/FeedbackWidget', () => ({ FeedbackWidget: () => null }));
vi.mock('./components/account/StudiosAccess', () => ({ StudiosAccess: () => null }));
vi.mock('./components/account/AccountDeletionGate', () => ({ default: () => null }));
vi.mock('./components/account/DeleteAccount', () => ({ DeleteAccountRow: () => null }));
vi.mock('./components/InviteFriends', () => ({ InviteFriends: () => null }));

import App from './App';

const person = (id: string): Person => ({ id, email: `${id}@example.invalid`, user_metadata: {} });
const SLOW = { timeout: 15_000 };
const nameReads = (value: string) => waitFor(() => expect(screen.getByLabelText('Name *')).toHaveValue(value), SLOW);

beforeAll(() => import('./components/AccountSettings'), 60_000);
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  world.user = person('ada');
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/?view=settings&tab=profile');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Settings › Profile with a new Name typed and not saved. */
const typeAName = async () => {
  const app = render(<App />);
  await nameReads('Saved ada');
  fireEvent.change(screen.getByLabelText('Name *'), { target: { value: 'Ada Typed' } });
  return {
    become: async (user: Person | null) => {
      world.user = user;
      await act(async () => app.rerender(<App />));
    }
  };
};

describe('App: a profile change that was not saved', { timeout: 60_000 }, () => {
  it('is still there after another studio from the studio menu and Back', async () => {
    await typeAName();
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Studios, switch studio' }));
    fireEvent.click(await screen.findByRole('link', { name: /^Chat Studio/ }, SLOW));
    await screen.findByText('Chat open', undefined, SLOW);
    expect(screen.queryByLabelText('Name *')).toBeNull();

    // Back works once Chat has its own entry: App's history steps are a chunk that can still be loading here.
    await waitFor(() => expect(window.location.search).toContain('view=chat'), SLOW);
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 30));
    });
    await nameReads('Ada Typed');
  });

  it('goes with a sign-out, also for the same person signing in again', async () => {
    const { become } = await typeAName();
    await become(null);
    expect(await screen.findByText('The sign-in page', undefined, SLOW)).toBeInTheDocument();
    await become(person('ada'));
    await nameReads('Saved ada');
  });

  it('is never shown to another account, and is gone when the first one is back', async () => {
    const { become } = await typeAName();
    await become(person('bea'));
    await nameReads('Saved bea');
    await become(person('ada'));
    await nameReads('Saved ada');
  });
});
