// @vitest-environment jsdom
// Where a load lands: the address decides, before anything has been asked of a server. A reload of an open comic never
// shows the front page, and a missing birth date is one line in My comics, never a trip to Settings.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Project } from './types';

const world = vi.hoisted(() => ({
  user: null as { id: string; email: string; user_metadata: object } | null,
  loading: true,
  projects: [] as unknown[],
  projectsLoaded: false,
  stored: 'boot-user' as string | null,
  dob: null as string | null,
  hydrate: null as null | ((id: string) => Promise<unknown>)
}));
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: world.user, session: null, loading: world.loading, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./services/supabase', async (orig) => ({ ...(await orig<object>()), getStoredSessionOwnerId: () => world.stored }));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({
    projects: world.projects,
    projectsLoaded: world.projectsLoaded,
    libraryState: world.projectsLoaded ? 'fresh' : 'loading',
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    duplicateProject: vi.fn(),
    getProject: (id: string) => (world.projects as Project[]).find((p) => p.id === id),
    hydrateProjectAssets: (id: string) => world.hydrate?.(id) ?? Promise.resolve((world.projects as Project[]).find((p) => p.id === id)),
    reloadProjects: vi.fn()
  })
}));
const status = vi.hoisted(() => ({ check: vi.fn() }));
vi.mock('./services/geminiService', () => ({ checkSystemStatus: status.check, checkSystemDiagnostics: vi.fn() }));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true }) }));
vi.mock('./services/productAccess', async (orig) => ({ ...(await orig<object>()), useProductAccess: () => null }));
vi.mock('./services/db', async (orig) => ({
  ...(await orig<object>()),
  getPrivateProfile: vi.fn(async () => ({ id: 'boot-user', dob: world.dob })),
  getUserProfile: vi.fn(async () => null),
  getProfileFace: vi.fn(async () => null)
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/NotificationBell', () => ({ NotificationBell: () => null }));
vi.mock('./components/HomePage', () => ({ HomePage: () => <p>The front page</p> }));
vi.mock('./components/AuthPage', () => ({ AuthPage: () => <p>The sign-in page</p> }));
vi.mock('./components/AccountSettings', () => ({ AccountSettings: ({ initialTab }: { initialTab?: string }) => <p>Settings, {initialTab}</p> }));
vi.mock('./components/comicstudio/ComicStudio', () => ({ ComicStudio: ({ projectId }: { projectId: string }) => <p>Studio open on {projectId}</p> }));
vi.mock('./components/ComicEditor', () => ({ ComicEditor: ({ project }: { project: Project }) => <p>Classic editor on {project.id}</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));

import App, { initialViewFromLocation } from './App';
import { profileNudgeKey } from './components/account/ProfileNudge';

const USER = { id: 'boot-user', email: 'reader@example.invalid', user_metadata: {} };
const comic = (id: string, studio: boolean): unknown => ({
  id, name: `Comic ${id}`, isPublic: false, createdAt: 1, updatedAt: 1,
  state: { step: 0, script: '', scenes: [], styleVariants: [], characters: [], items: [], locations: [], panels: [], ...(studio ? { studioVersion: 4, studioPages: 2 } : {}) }
});
const open = (address: string) => window.history.replaceState(null, '', address);

// The page's own chunk, read once here so no test waits on it.
beforeAll(() => import('./components/ProjectDashboard'), 60_000);
beforeEach(() => {
  Object.assign(world, { user: null, loading: true, projects: [], projectsLoaded: false, stored: 'boot-user', dob: '2000-01-01', hydrate: null });
  localStorage.clear();
  open('/');
});
afterEach(cleanup);

describe('initialViewFromLocation', () => {
  const at = (path: string, signedIn = true) => initialViewFromLocation(new URL(path, 'https://comics.example'), signedIn);
  it('an open comic starts in the studio, or at sign-in when this browser holds no session', () => {
    expect(at('/?view=studio&id=abc&task=art')).toEqual({ view: 'comicstudio', studioId: 'abc' });
    expect(at('/?view=studio&id=abc', false)).toEqual({ view: 'auth' });
    expect(at('/?view=editor&id=old')).toEqual({ view: 'dashboard' });
  });
  it('every other address lands where it did', () => {
    expect(at('/')).toEqual({ view: 'home' });
    for (const view of ['dashboard', 'settings', 'auth', 'terms', 'privacy', 'gallery', 'images', 'chat']) expect(at(`/?view=${view}`)).toEqual({ view });
    expect(at('/?view=auth&mode=signup', false)).toEqual({ view: 'auth' });
    expect(at('/?view=read&id=abc')).toEqual({ view: 'home' });
    expect(at('/?view=nonsense')).toEqual({ view: 'home' });
    expect(at('/models')).toEqual({ view: 'home' });
    expect(at('/share/token?view=studio&id=abc')).toEqual({ view: 'home' });
    expect(at('/c/a-comic-1a2b3c')).toEqual({ view: 'publiccomic' });
  });
});

describe('a reload of an open comic', () => {
  it('goes from the loader straight to the comic, before the library has loaded, and never through the front page', async () => {
    open('/?view=studio&id=c1&task=art');
    const app = render(<App />);
    const steps: string[] = [];
    const note = () => steps.push(document.body.textContent ?? '');
    note();
    world.user = USER;
    world.loading = false;
    await act(async () => app.rerender(<App />));
    note();
    await screen.findByText('Studio open on c1');
    note();
    world.projects = [comic('c1', true)];
    world.projectsLoaded = true;
    await act(async () => app.rerender(<App />));
    note();
    expect(steps.join('\n')).not.toMatch(/front page|sign-in page/);
    expect(screen.getByText('Studio open on c1')).toBeInTheDocument();
    expect(window.location.search).toBe('?view=studio&id=c1&task=art');
    // Nothing on the way asked the backend how it is: a load must not wake it for a line in the console.
    expect(status.check).not.toHaveBeenCalled();
  });

  it('a classic comic behind a studio link opens in its own editor once the list names it', async () => {
    open('/?view=studio&id=old');
    world.user = USER;
    world.loading = false;
    const app = render(<App />);
    await screen.findByText('Studio open on old');
    world.projects = [comic('old', false)];
    world.projectsLoaded = true;
    await act(async () => app.rerender(<App />));
    await screen.findByText('Classic editor on old');
    await waitFor(() => expect(window.location.search).toBe('?view=editor&id=old'));
  });

  it('a stored session that turns out to be over shows sign-in and keeps the comic’s address', async () => {
    open('/?view=studio&id=c1');
    const app = render(<App />);
    world.loading = false;
    await act(async () => app.rerender(<App />));
    expect(await screen.findByText('The sign-in page')).toBeInTheDocument();
    expect(window.location.search).toContain('id=c1');
  });
});

describe('a missing birth date', () => {
  it('is one line in My comics: the address never moves, Add opens the profile, Not now rests it for two weeks', async () => {
    open('/?view=dashboard');
    Object.assign(world, { user: USER, loading: false, dob: null, projects: [comic('c1', true)], projectsLoaded: true });
    const app = render(<App />);
    expect(await screen.findByText('Add your date of birth to finish your profile.')).toBeInTheDocument();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(window.location.search).toBe('?view=dashboard');
    expect(screen.queryByText(/^Settings/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByText(/Add your date of birth/)).toBeNull();
    const until = Number(localStorage.getItem(profileNudgeKey(USER.id)));
    expect(until).toBeGreaterThan(Date.now() + 13 * 24 * 60 * 60 * 1000);
    app.unmount();

    localStorage.clear();
    render(<App />);
    await screen.findByText(/Add your date of birth/);
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Settings, profile')).toBeInTheDocument();
  });
});
