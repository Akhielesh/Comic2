// @vitest-environment jsdom
// fx-nav: system Back (Android Back, an iOS edge swipe, the browser's button) from a comic returns to My comics, a
// reload keeps the comic, a second Back is predictable, and the tab names the view. The real App on the comics host,
// signed in, with the real My comics frame, URL sync and Back stack; the open comic is a stand-in that opens a sheet
// and the side panel's drawer through the real back stack, names its tab as ComicStudio does, and nothing reaches the
// network. Synthetic comics only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from './types';

const USER = { id: 'acct-history-user', email: 'reader@example.invalid', user_metadata: { display_name: 'Ada Example' }, updated_at: 'x' };
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: USER, session: null, loading: false, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

const NOW = Date.UTC(2026, 10, 19, 12);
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
    hydrateProjectAssets: vi.fn(),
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
  getPrivateProfile: vi.fn(async () => ({ id: 'acct-history-user', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: 'acct-history-user', username: 'ada', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'ada', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: true, leaving: false, ownsChrome: () => false })
}));
// Settings is its own screen with its own tests: a stand-in with its Back.
vi.mock('./components/AccountSettings', () => ({
  AccountSettings: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="settings">
      <button type="button" onClick={onClose}>
        Back
      </button>
    </div>
  )
}));
// The open comic: a stand-in with the studio's ways out (its Back, the panel drawer's My comics, another comic,
// Images), a sheet and the drawer as real back-stack layers, and the tab named as ComicStudio names it (and restored).
vi.mock('./components/comicstudio/ComicStudio', async () => {
  const { useBackLayer } = await import('./components/comicstudio/mobile/backStack');
  const { requestAccountSettings } = await import('./components/account/accountNav');
  const Studio = ({ projectId, onBack, panel }: { projectId: string; onBack: () => void; panel?: { onOpenStudioWork?: (id: string) => void; onImages?: () => void } }) => {
    const [sheet, setSheet] = React.useState(false);
    const [drawer, setDrawer] = React.useState(false);
    useBackLayer(sheet, () => setSheet(false), 'sheet:Comic settings');
    useBackLayer(drawer, () => setDrawer(false), 'side:Project navigation');
    React.useEffect(() => {
      const previous = document.title;
      document.title = `Comic ${projectId} · Comic Studio`;
      return () => {
        document.title = previous;
      };
    }, [projectId]);
    // In the drawer every choice closes it first, in the same tap (ComicStudio's sidePanel `closing`).
    const closing = (action: () => void) => () => {
      setDrawer(false);
      action();
    };
    return (
      <div data-testid="studio">
        <p>Studio open on {projectId}</p>
        <button type="button" onClick={onBack}>
          Back to My comics
        </button>
        <button type="button" onClick={() => setSheet(true)}>
          Comic settings
        </button>
        <button type="button" onClick={() => requestAccountSettings('settings')}>
          Your API keys
        </button>
        {sheet && <div role="dialog" aria-label="Comic settings" />}
        <button type="button" onClick={() => setDrawer(true)}>
          Open project navigation
        </button>
        {drawer && (
          <div role="dialog" aria-label="Project navigation">
            <button type="button" onClick={closing(onBack)}>
              My comics
            </button>
            <button type="button" onClick={closing(() => panel?.onOpenStudioWork?.('p2'))}>
              Glass Harbour
            </button>
            <button type="button" onClick={closing(() => panel?.onImages?.())}>
              Images
            </button>
          </div>
        )}
      </div>
    );
  };
  return { ComicStudio: Studio };
});
vi.mock('./services/standaloneImages', async (original) => ({
  ...(await original<object>()),
  loadImageHistory: async () => ({ images: [], hasMore: false })
}));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));
vi.mock('./components/feedback/FeedbackWidget', () => ({ FeedbackWidget: () => null }));
vi.mock('./components/DataRescue', () => ({ DataRescue: () => null }));
vi.mock('./components/ReadinessChecklist', () => ({ ReadinessChecklist: () => null }));
vi.mock('./components/common/SmartImage', () => ({ SmartImage: ({ alt }: { alt: string }) => <span aria-label={alt} /> }));
vi.mock('./components/modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));
vi.mock('./components/comicstudio/studioApi', async (orig) => ({ ...(await orig<object>()), streamStudio: vi.fn() }));

import App from './App';
import { HISTORY_LAYERS_KEY, historyLayers, resetBackStack } from './components/comicstudio/mobile/backStack';
import { NAV_STATE_KEY } from './services/appHistory';

/** A fresh entry at the end of the session history (pushing drops the forward entries an earlier test left). */
const goTo = (search: string) => window.history.pushState({}, '', `/${search}`);
const search = () => window.location.search;
const SLOW = { timeout: 15_000 };
const project = (id: string, name: string, at: number): Project => ({ id, name, createdAt: at - 86_400_000, updatedAt: at, state: state() });

/** System Back / Forward: the browser moves, then tells the page (popstate), then App and the back stack follow. */
const systemBack = async () => {
  await act(async () => {
    window.history.back();
    await new Promise((r) => setTimeout(r, 30));
  });
};
const systemForward = async () => {
  await act(async () => {
    window.history.forward();
    await new Promise((r) => setTimeout(r, 30));
  });
};
const findMyComics = () => screen.findByRole('button', { name: 'Account and settings' }, SLOW);
const openComic = async (name: RegExp, id: string) => {
  fireEvent.click(screen.getAllByRole('link', { name })[0]);
  expect(await screen.findByText(`Studio open on ${id}`, undefined, SLOW)).toBeInTheDocument();
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  projectsState.list = [project('p1', 'Salt Road', NOW), project('p2', 'Glass Harbour', NOW - 3_600_000)];
  sessionStorage.clear();
  localStorage.clear();
  resetBackStack();
});

afterEach(() => {
  cleanup();
  resetBackStack();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

describe('App: system Back from a comic', { timeout: 40_000 }, () => {
  it('My comics → a comic → Back lands on My comics, on the entry it came from; Forward reopens the comic', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await waitFor(() => expect(document.title).toBe('My comics · Comic Studio'));
    const start = window.history.length;
    await openComic(/^Salt Road/, 'p1');
    // One new entry for the comic; My comics keeps its own address under it.
    expect(search()).toBe('?view=studio&id=p1');
    expect(window.history.length).toBe(start + 1);
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'dashboard', comic: true });
    // The open comic names the tab itself.
    expect(document.title).toBe('Comic p1 · Comic Studio');

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
    await findMyComics();
    await waitFor(() => expect(document.title).toBe('My comics · Comic Studio'));

    await systemForward();
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=studio&id=p1');
    // Forward added nothing.
    expect(window.history.length).toBe(start + 1);
  });

  it('a reload keeps the comic, and Back after it still returns to My comics', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    const length = window.history.length;
    // Reload: the page starts again on the same entry, with its history state.
    cleanup();
    render(<App />);
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=studio&id=p1');
    expect(window.history.length).toBe(length);

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
    await findMyComics();
  });

  it('with a sheet open, Back closes the sheet and the comic stays; the next Back leaves it', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    fireEvent.click(screen.getByRole('button', { name: 'Comic settings' }));
    expect(screen.getByRole('dialog', { name: 'Comic settings' })).toBeInTheDocument();
    // The sheet's entry keeps the comic's address.
    expect(search()).toBe('?view=studio&id=p1');

    await systemBack();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Comic settings' })).toBeNull());
    expect(screen.getByText('Studio open on p1')).toBeInTheDocument();
    expect(search()).toBe('?view=studio&id=p1');

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('the studio’s own Back goes back over the comic’s entry: no duplicate My comics, and Forward reopens it', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    const start = window.history.length;
    await openComic(/^Salt Road/, 'p1');
    expect(window.history.length).toBe(start + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Back to My comics' }));
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    expect(window.history.length).toBe(start + 1);
    expect(window.history.state?.[NAV_STATE_KEY]?.below).toBeUndefined();

    await systemForward();
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
  });

  it('My comics from the drawer: the drawer’s entry and the comic’s go in ONE traversal, none left behind', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    fireEvent.click(screen.getByRole('button', { name: 'Open project navigation' }));
    expect(historyLayers()).toHaveLength(1);
    const go = vi.spyOn(window.history, 'go');
    const back = vi.spyOn(window.history, 'back');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('button', { name: 'My comics' }));
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 900));
    });
    expect(go.mock.calls).toEqual([[-2]]);
    expect(back).not.toHaveBeenCalled();
    expect(window.history.state?.[HISTORY_LAYERS_KEY]).toBeUndefined();
  });

  it('another comic from the drawer keeps the studio’s one entry: Back from it returns to My comics', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    const start = window.history.length;
    await openComic(/^Salt Road/, 'p1');
    fireEvent.click(screen.getByRole('button', { name: 'Open project navigation' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('button', { name: 'Glass Harbour' }));
    expect(await screen.findByText('Studio open on p2', undefined, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=studio&id=p2'));
    // On the studio's own entry (the drawer's was popped first), now saying p2; nothing new was pushed.
    await waitFor(() => expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'dashboard', comic: true }));
    expect(window.history.state?.[HISTORY_LAYERS_KEY]).toBeUndefined();
    expect(window.history.length).toBe(start + 2);

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('Images from the drawer adds an entry: Back returns to the comic, then to My comics', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    fireEvent.click(screen.getByRole('button', { name: 'Open project navigation' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Project navigation' })).getByRole('button', { name: 'Images' }));
    expect(await screen.findByLabelText(/Describe your image/, {}, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=images'));
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'comicstudio' });
    await waitFor(() => expect(document.title).toBe('Images · Comic Studio'));

    await systemBack();
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=studio&id=p1');
    // The drawer's entry went before Images' was written: this Back landed on the comic's own entry.
    expect(window.history.state?.[HISTORY_LAYERS_KEY]).toBeUndefined();
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('a comic → Settings → its Back → the comic shares one place: system Back then returns to My comics', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    const length = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: 'Your API keys' }));
    fireEvent.click(within(await screen.findByTestId('settings', undefined, SLOW)).getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=studio&id=p1'));
    expect(window.history.length).toBe(length);

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('a second Back from My comics follows the entry before it, and every view names the tab', async () => {
    goTo('?view=privacy');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe('Privacy · DreamStream'));
    const start = window.history.length;
    // The header's My comics adds ONE entry (it used to add two).
    fireEvent.click(screen.getAllByRole('button', { name: 'My comics' })[0]);
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    expect(window.history.length).toBe(start + 1);
    await openComic(/^Salt Road/, 'p1');

    await systemBack();
    await findMyComics();
    expect(search()).toBe('?view=dashboard');
    await systemBack();
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=privacy');
    await waitFor(() => expect(document.title).toBe('Privacy · DreamStream'));
  });
});
