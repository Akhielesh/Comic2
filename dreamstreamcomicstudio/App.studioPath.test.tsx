// @vitest-environment jsdom
// ios2-media: Studio paths across sign-in and sign-out (services/studioPaths.ts, docs/ios/README.md § 3.5). A path opened
// signed out waits in this tab and is applied once someone signs in; once applied, a sign-out holds nothing, so the next
// account on a shared device (a new page after Google's redirect) never gets the last person's idea, look or step. The
// real App on the main host with the real New comic form; auth is a stand-in the test switches. Synthetic data only.
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from './types';

const ALICE = { id: 'acct-path-alice', email: 'alice@example.invalid', user_metadata: { display_name: 'Alice Example' }, updated_at: 'x' };
const BEN = { id: 'acct-path-ben', email: 'ben@example.invalid', user_metadata: { display_name: 'Ben Example' }, updated_at: 'x' };
const auth = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, session: null, loading: false, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

const state = (): ComicState =>
  ({
    step: 0,
    maxStepReached: 0,
    script: '',
    scenes: [],
    styleVariants: [],
    stylePrompt: '',
    styleCategory: '',
    styleAspectRatio: '2:3',
    imageResolution: '2K',
    characters: [],
    items: [],
    locations: [],
    layoutType: 'grid',
    panels: [],
    studioVersion: 4,
    studioPages: 6
  }) as ComicState;
const projectsState = vi.hoisted(() => ({ list: [] as Project[] }));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({
    projects: projectsState.list,
    projectsLoaded: true,
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    duplicateProject: vi.fn(),
    getProject: (id: string) => projectsState.list.find((p) => p.id === id),
    startGeneration: vi.fn(),
    stopGeneration: vi.fn(),
    hydrateProjectAssets: vi.fn(async (id: string) => projectsState.list.find((p) => p.id === id)),
    reloadProjects: vi.fn()
  })
}));
vi.mock('./services/geminiService', () => ({
  checkSystemStatus: vi.fn(async () => ({ status: 'ok' })),
  checkSystemDiagnostics: vi.fn(async () => ({ status: 'ok' }))
}));
vi.mock('./hooks/useIsAdmin', () => ({ useIsAdmin: () => false }));
vi.mock('./components/account/useAdminAccess', () => ({
  useAdminAccess: () => ({ isAdmin: false, isModerator: false, access: null, checked: true })
}));
vi.mock('./services/productAccess', async (orig) => ({ ...(await orig<object>()), useProductAccess: () => null }));
vi.mock('./services/db', async (orig) => ({
  ...(await orig<object>()),
  getPrivateProfile: vi.fn(async () => ({ id: (auth.user as { id: string } | null)?.id, dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: (auth.user as { id: string } | null)?.id, username: 'someone', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'someone', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: false, leaving: false, ownsChrome: () => false })
}));
vi.mock('./components/comicstudio/ComicStudio', () => ({
  ComicStudio: ({ projectId }: { projectId: string }) => <div data-testid="studio">Studio open on {projectId}</div>
}));
vi.mock('./components/chat/AIChatPlatform', () => ({ AIChatPlatform: () => <p>Chat open</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));
vi.mock('./components/feedback/FeedbackWidget', () => ({ FeedbackWidget: () => null }));
vi.mock('./components/DataRescue', () => ({ DataRescue: () => null }));
vi.mock('./components/ReadinessChecklist', () => ({ ReadinessChecklist: () => null }));
vi.mock('./components/common/SmartImage', () => ({ SmartImage: ({ alt }: { alt: string }) => <span aria-label={alt} /> }));
vi.mock('./components/modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));
vi.mock('./components/comicstudio/studioApi', async (orig) => ({ ...(await orig<object>()), streamStudio: vi.fn() }));
// The step a held path names reaches the studio through requestTaskTarget (the studio itself is a stand-in here).
const tasks = vi.hoisted(() => ({ requested: [] as unknown[][] }));
vi.mock('./components/comicstudio/home/workspaceTaskTarget', async (orig) => ({
  ...(await orig<object>()),
  requestTaskTarget: (...args: unknown[]) => void tasks.requested.push(args)
}));

import App from './App';
import { resetBackStack } from './components/comicstudio/mobile/backStack';
import { STUDIO_PATH_KEY, holdStudioPath } from './services/studioPaths';

const SLOW = { timeout: 15_000 };
// My comics and its start forms are lazy: their code first, so no test waits for it on its own clock.
beforeAll(async () => {
  await import('./components/ProjectDashboard');
  await (await import('./components/comicstudio/start/startForms')).startForms.fetch();
}, 120_000);
const LIBRARY_PICK_KEY = 'comicstudio.library-look.v1';
const NOW = Date.UTC(2026, 11, 1, 12);
const project = (id: string, name: string): Project => ({ id, name, createdAt: NOW - 86_400_000, updatedAt: NOW, state: state() });
const settle = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
};
/** New comic's story box once it holds `words` (a Library look opens it at once; the path's words follow a moment later). */
const ideaHolding = async (words: string) => {
  const box = () => screen.getByRole('textbox', { name: 'Your story' }) as HTMLTextAreaElement;
  await waitFor(() => expect(box().value).toContain(words), SLOW);
  return box();
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  projectsState.list = [];
  tasks.requested = [];
  sessionStorage.clear();
  localStorage.clear();
  resetBackStack();
  auth.user = null;
});

afterEach(() => {
  cleanup();
  resetBackStack();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  auth.user = null;
  window.history.replaceState({}, '', '/');
});

describe('App: Studio paths across sign-in and sign-out', { timeout: 60_000 }, () => {
  it('opened signed out, an idea waits in this tab (never in the address) and fills New comic once signed in', async () => {
    window.history.replaceState({}, '', '/?view=dashboard#idea=A%20fox%20who%20paints');
    const view = render(<App />);
    await waitFor(() => expect(sessionStorage.getItem(STUDIO_PATH_KEY) ?? '').toContain('A fox who paints'), SLOW);
    expect(window.location.hash).not.toContain('idea');
    auth.user = ALICE;
    view.rerender(<App />);
    await ideaHolding('A fox who paints');
    // Taken once: nothing of it waits for anyone else.
    expect(sessionStorage.getItem(STUDIO_PATH_KEY)).toBeNull();
  });

  it('a sign-out after the path was used holds nothing; the next account on the tab never gets the idea or the look', async () => {
    window.history.replaceState({}, '', '/?view=dashboard&look=DSOriginalWest001#idea=A%20private%20letter');
    auth.user = ALICE;
    const view = render(<App />);
    const box = await ideaHolding('A private letter');
    // The look came with it, as New comic's Look chip; its art direction is not in the box. Nothing was made or sent.
    expect(box.value).toBe('A private letter');
    expect(screen.getByRole('button', { name: /^Look: Like / })).toBeTruthy();
    expect(screen.queryByTestId('studio')).toBeNull();
    // Alice signs out from the menu: no reload.
    auth.user = null;
    view.rerender(<App />);
    await settle();
    expect(sessionStorage.getItem(STUDIO_PATH_KEY)).toBeNull();
    expect(sessionStorage.getItem(LIBRARY_PICK_KEY)).toBeNull();
    // Ben signs in with Google: a full redirect, so a new page on a plain address.
    cleanup();
    window.history.replaceState({}, '', '/?view=dashboard');
    auth.user = BEN;
    render(<App />);
    await settle();
    await settle();
    expect(screen.queryByDisplayValue(/A private letter/)).toBeNull();
    expect(sessionStorage.getItem(STUDIO_PATH_KEY)).toBeNull();
  });

  it('a comic’s step held over the sign-in opens when that comic does, and only that comic, and only without its own step', async () => {
    projectsState.list = [project('p1', 'Salt Road'), project('p2', 'Night Ferry')];
    holdStudioPath({ newComic: null, task: { id: 'p1', task: 'premiere' } });
    window.history.replaceState({}, '', '/?view=studio&id=p1');
    auth.user = ALICE;
    render(<App />);
    await waitFor(() => expect(tasks.requested).toEqual([[ALICE.id, 'p1', 'premiere']]), SLOW);
    cleanup();

    // Another comic's page: the held step is dropped, never applied to it.
    tasks.requested = [];
    holdStudioPath({ newComic: null, task: { id: 'p1', task: 'premiere' } });
    window.history.replaceState({}, '', '/?view=studio&id=p2');
    render(<App />);
    await settle();
    await settle();
    expect(tasks.requested).toEqual([]);
    expect(sessionStorage.getItem(STUDIO_PATH_KEY)).toBeNull();
    cleanup();

    // The address names its own step: that one stands (the studio reads it), the held one is not added.
    holdStudioPath({ newComic: null, task: { id: 'p1', task: 'premiere' } });
    window.history.replaceState({}, '', '/?view=studio&id=p1&task=pages');
    render(<App />);
    await settle();
    await settle();
    expect(tasks.requested).toEqual([]);
  });
});
