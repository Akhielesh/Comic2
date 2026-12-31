// @vitest-environment jsdom
// fx-nav: system Back (Android Back, an iOS edge swipe, the browser's button) from a comic returns to My comics, a
// reload keeps the comic, a second Back is predictable, and the tab names the view. The real App on the comics host,
// signed in, with the real My comics frame, URL sync and Back stack; the open comic is a stand-in that opens a sheet
// and the side panel's drawer through the real back stack, names its tab as ComicStudio does, and nothing reaches the
// network. Synthetic comics only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
  getPrivateProfile: vi.fn(async () => ({ id: 'acct-history-user', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: 'acct-history-user', username: 'ada', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'ada', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
// The comics host, except where a test opens the main site (the catalog's /models lives there).
const hostState = vi.hoisted(() => ({ comics: true }));
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: hostState.comics, leaving: false, ownsChrome: () => false })
}));
// Settings is its own screen with its own tests: a stand-in with its Back and a legal page's row.
vi.mock('./components/AccountSettings', () => ({
  AccountSettings: ({ onClose, onNavigate }: { onClose: () => void; onNavigate?: (view: string) => void }) => (
    <div data-testid="settings">
      <button type="button" onClick={onClose}>
        Back
      </button>
      <button type="button" onClick={() => onNavigate?.('privacy')}>
        Privacy Policy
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
// The reader: a stand-in that, as the real readers, pushes a back layer as it mounts (Back closes the comic) and leaves
// that layer before it navigates (the reader's Edit, its header's account link, a comment author's profile).
vi.mock('./components/ComicReader', async () => {
  const { useBackLayer } = await import('./components/comicstudio/mobile/backStack');
  const Reader = ({ project, onClose, onNavigate }: { project: Project; onClose: () => void; onNavigate: (view: string, id?: string) => void }) => {
    const leave = useBackLayer(true, onClose, `reader:${project.id}`);
    const navigate = (view: string, id?: string) => leave(() => (id === undefined ? onNavigate(view) : onNavigate(view, id)), { final: false });
    return (
      <div data-testid="reader">
        <p>Reading {project.id}</p>
        <button type="button" onClick={() => navigate('comicstudio', 'p1')}>
          Edit Salt Road
        </button>
        <button type="button" onClick={() => navigate('settings')}>
          Your account
        </button>
        <button type="button" onClick={() => navigate('profile', 'mara')}>
          Mara’s profile
        </button>
      </div>
    );
  };
  return { ComicReader: Reader };
});
// An older comic's workspaces (the classic editor, Page Studio) and a profile: stand-ins with their ways out.
vi.mock('./components/ComicEditor', () => ({
  ComicEditor: ({ project, onBack }: { project: Project; onBack: () => void }) => (
    <div data-testid="classic-editor">
      <p>Editing {project.id}</p>
      <button type="button" onClick={onBack}>
        Back to My comics
      </button>
    </div>
  )
}));
vi.mock('./components/pagestudio/PageStudio', () => ({
  PageStudio: ({ project }: { project: Project }) => <div data-testid="page-studio">Page Studio on {project.id}</div>
}));
vi.mock('./components/PublicProfile', () => ({
  PublicProfile: ({ username }: { username: string }) => <div data-testid="profile">Profile of {username}</div>
}));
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
import { requestAccountSettings } from './components/account/accountNav';
import { HISTORY_LAYERS_KEY, historyLayers, resetBackStack } from './components/comicstudio/mobile/backStack';
import { NAV_STATE_KEY } from './services/appHistory';

/** A fresh entry at the end of the session history (pushing drops the forward entries an earlier test left). */
const goTo = (search: string) => window.history.pushState({}, '', `/${search}`);
const search = () => window.location.search;
const SLOW = { timeout: 15_000 };
const project = (id: string, name: string, at: number): Project => ({ id, name, createdAt: at - 86_400_000, updatedAt: at, state: state() });
/** An older comic: made in the classic editor or Page Studio (no studio version). */
const olderComic = (id: string, name: string, at: number, pipelineMode: 'classic' | 'pagestudio'): Project => ({
  ...project(id, name, at),
  state: { ...state(), studioVersion: undefined, studioPages: undefined, pipelineMode } as ComicState
});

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
  await waitFor(() => expect(search()).toBe(`?view=studio&id=${id}`)); // the address follows in an effect
};

// My comics and New comic are lazy: their code first, so no test waits for it on its own clock.
beforeAll(async () => {
  await import('./components/ProjectDashboard');
  await (await import('./components/comicstudio/start/startForms')).startForms.fetch();
}, 120_000);

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  projectsState.list = [project('p1', 'Salt Road', NOW), project('p2', 'Glass Harbour', NOW - 3_600_000)];
  hostState.comics = true;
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
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'comicstudio', belowId: 'p1' });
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

  it('a comic → Settings → Settings’ Back goes back over Settings’ entry to the comic; system Back then returns to My comics', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    const length = window.history.length;
    fireEvent.click(screen.getByRole('button', { name: 'Your API keys' }));
    await screen.findByTestId('settings', undefined, SLOW);
    await waitFor(() => expect(search()).toBe('?view=settings&tab=settings'));
    // Settings has an entry of its own, above the comic's.
    expect(window.history.length).toBe(length + 1);
    fireEvent.click(within(screen.getByTestId('settings')).getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=studio&id=p1'));
    // On the comic's own entry again (Settings' is ahead, for Forward): nothing new was written.
    await waitFor(() => expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'dashboard', comic: true }));
    expect(window.history.length).toBe(length + 1);

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('system Back from Settings opened in a comic returns to that comic, as Settings’ Back does', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await openComic(/^Salt Road/, 'p1');
    fireEvent.click(screen.getByRole('button', { name: 'Your API keys' }));
    await screen.findByTestId('settings', undefined, SLOW);
    await waitFor(() => expect(search()).toBe('?view=settings&tab=settings'));

    await systemBack();
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    expect(screen.queryByTestId('settings')).toBeNull();
    expect(search()).toBe('?view=studio&id=p1');
    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('studio')).toBeNull());
    expect(search()).toBe('?view=dashboard');
  });

  it('system Back from Settings opened on My comics returns to My comics, not past it', async () => {
    goTo('?view=privacy');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'My comics' })[0]);
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    act(() => requestAccountSettings('profile'));
    await screen.findByTestId('settings', undefined, SLOW);
    await waitFor(() => expect(search()).toBe('?view=settings&tab=profile'));

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('settings')).toBeNull());
    await findMyComics();
    expect(search()).toBe('?view=dashboard');
    // Forward shows Settings again; its own Back then goes back over it, so the next Back still leads to Privacy.
    await systemForward();
    await screen.findByTestId('settings', undefined, SLOW);
    fireEvent.click(within(screen.getByTestId('settings')).getByRole('button', { name: 'Back' }));
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    await systemBack();
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=privacy');
  });

  it('a legal page has a Back of its own inside the app: to the Settings that opened it, or to My comics', async () => {
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage: () => new Promise(() => undefined) } } };
    try {
      goTo('?view=dashboard');
      render(<App />);
      await findMyComics();
      act(() => requestAccountSettings('legal'));
      fireEvent.click(within(await screen.findByTestId('settings', undefined, SLOW)).getByRole('button', { name: 'Privacy Policy' }));
      expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
      await waitFor(() => expect(search()).toBe('?view=privacy'));
      expect(screen.queryByRole('button', { name: 'DreamStream Comic Studio, home' })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      fireEvent.click(within(await screen.findByTestId('settings', undefined, SLOW)).getByRole('button', { name: 'Back' }));
      await waitFor(() => expect(screen.queryByTestId('settings')).toBeNull());
      await findMyComics();
      await waitFor(() => expect(search()).toBe('?view=dashboard'));

      // Opened at its address: nothing of ours is under it.
      cleanup();
      goTo('?view=privacy');
      render(<App />);
      fireEvent.click(await screen.findByRole('button', { name: 'Back' }, SLOW));
      await waitFor(() => expect(search()).toBe('?view=dashboard'), SLOW);
    } finally {
      delete (window as unknown as { webkit?: unknown }).webkit;
    }
  });

  it('in a browser, which has its own Back, a legal page keeps the lockup', async () => {
    goTo('?view=privacy');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'DreamStream Comic Studio, home' }, SLOW)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('Images’ way back to My comics goes back over Images’ entry: the next Back never reopens Images', async () => {
    goTo('?view=privacy');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'My comics' })[0]);
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    const length = window.history.length;
    fireEvent.click(screen.getAllByRole('button', { name: 'Images' })[0]);
    expect(await screen.findByLabelText(/Describe your image/, {}, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=images'));
    expect(window.history.length).toBe(length + 1);
    fireEvent.click(screen.getAllByRole('button', { name: 'Back to My comics' })[0]);
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    expect(window.history.length).toBe(length + 1);
    await waitFor(() => expect(document.title).toBe('My comics · Comic Studio'));

    await systemBack();
    expect(await screen.findByRole('heading', { name: 'Privacy Policy' }, SLOW)).toBeInTheDocument();
    expect(search()).toBe('?view=privacy');
  });

  it('Back from a comic onto a reader’s entry reopens that reader: the studio never stays under a reader’s address', async () => {
    goTo('?view=read&id=p2');
    render(<App />);
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    fireEvent.click(screen.getByRole('button', { name: 'Edit Salt Road' }));
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeInTheDocument();
    await waitFor(() => expect(search()).toBe('?view=studio&id=p1'));

    await systemBack();
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    expect(screen.queryByTestId('studio')).toBeNull();
    expect(search()).toBe('?view=read&id=p2');
  });

  it('the New comic form names the tab', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    await waitFor(() => expect(document.title).toBe('My comics · Comic Studio'));
    fireEvent.click(screen.getAllByRole('button', { name: 'New comic' })[0]);
    await waitFor(() => expect(document.title).toBe('New comic · Comic Studio'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Back to My comics' })[0]);
    await waitFor(() => expect(document.title).toBe('My comics · Comic Studio'));
  });

  it('the catalog’s header Library leaves /models for /?view=gallery; Back returns to the catalog, Forward to the Library', async () => {
    hostState.comics = false;
    window.history.pushState({}, '', '/models');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Models' }, SLOW)).toBeInTheDocument();
    const length = window.history.length;
    // The studio menu → Library.
    fireEvent.click(screen.getByRole('button', { name: 'DreamStream Models, switch studio' }));
    fireEvent.click(await screen.findByRole('link', { name: /^Library/ }, SLOW));
    // The catalog stays, and so does its address, until the Library can be shown.
    await waitFor(() => expect(`${window.location.pathname}${search()}`).toBe('/?view=gallery'), SLOW);
    expect(window.history.length).toBe(length + 1);
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull());

    await systemBack();
    expect(await screen.findByRole('heading', { name: 'Models' }, SLOW)).toBeInTheDocument();
    expect(window.location.pathname).toBe('/models');
    await systemForward();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Models' })).toBeNull());
    expect(`${window.location.pathname}${search()}`).toBe('/?view=gallery');
  });

  it('choosing the studio that is already open adds no entry, and leaves its New comic form for My comics', async () => {
    hostState.comics = false;
    window.history.pushState({}, '', '/models');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Models' }, SLOW)).toBeInTheDocument();
    const length = window.history.length;
    const choose = async (from: string, to: RegExp) => {
      fireEvent.click(screen.getByRole('button', { name: `DreamStream ${from}, switch studio` }));
      fireEvent.click(await screen.findByRole('link', { name: to }, SLOW));
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Switch studio' })).toBeNull());
    };
    await choose('Models', /^Models/);
    expect(window.history.length).toBe(length);
    await choose('Models', /^Comic Studio/);
    await waitFor(() => expect(search()).toBe('?view=dashboard'), SLOW);
    fireEvent.click((await screen.findAllByRole('button', { name: 'New comic' }, SLOW))[0]);
    await waitFor(() => expect(document.title).toBe('New comic · DreamStream'));
    await choose('Comic Studio', /^Comic Studio/);
    await waitFor(() => expect(document.title).toBe('My comics · DreamStream'));
    expect(window.history.length).toBe(length + 1);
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

  it('Settings opened in a reader: Settings’ Back reopens the reader on its own entry, and it stays open', async () => {
    goTo('?view=read&id=p2');
    render(<App />);
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    // The reader's back layer sits on its own entry.
    await waitFor(() => expect(historyLayers()).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Your account' }));
    await screen.findByTestId('settings', undefined, SLOW);
    await waitFor(() => expect(search()).toBe('?view=settings'));
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'reader' });
    const length = window.history.length;

    fireEvent.click(within(screen.getByTestId('settings')).getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    await waitFor(() => expect(search()).toBe('?view=read&id=p2'));
    // Settings' entry was gone back over BEFORE the reader showed: its layer is on the reader's own entry, and the reader
    // is still open once everything has settled.
    await waitFor(() => expect(historyLayers()).toHaveLength(1));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 900));
    });
    expect(screen.getByTestId('reader')).toHaveTextContent('Reading p2');
    expect(window.history.length).toBe(length);

    // Back then closes the reader, as it always does.
    await systemBack();
    // The reader stays until the page under it is ready.
    await waitFor(() => expect(screen.queryByTestId('reader')).toBeNull(), SLOW);
  });

  it('a profile opened from a reader has an entry of its own: system Back returns to the reader', async () => {
    goTo('?view=read&id=p2');
    render(<App />);
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    fireEvent.click(screen.getByRole('button', { name: 'Mara’s profile' }));
    expect(await screen.findByTestId('profile', undefined, SLOW)).toHaveTextContent('Profile of mara');
    await waitFor(() => expect(search()).toBe('?view=profile'));
    // Its username rides in its entry, so Back or Forward onto it shows that profile again.
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'reader', profile: 'mara' });

    await systemBack();
    expect(await screen.findByTestId('reader', undefined, SLOW)).toHaveTextContent('Reading p2');
    expect(screen.queryByTestId('profile')).toBeNull();
    expect(search()).toBe('?view=read&id=p2');
  });

  it('a Library sample keeps the Library’s entry its own: My comics from it adds one entry, and Back returns to the sample', async () => {
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    fireEvent.click(screen.getAllByRole('button', { name: 'Library' })[0]);
    const sample = await screen.findByRole('link', { name: 'Read The Last Tram' }, SLOW);
    await waitFor(() => expect(search()).toBe('?view=gallery'));
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'dashboard' });
    fireEvent.click(sample);
    await waitFor(() => expect(search()).toBe('?view=gallery&sample=last-tram'));
    // The sample's entry is the Library's own: it carries nothing of App's.
    expect(window.history.state?.[NAV_STATE_KEY]).toBeUndefined();
    const length = window.history.length;

    fireEvent.click(screen.getAllByRole('button', { name: 'My comics' })[0]);
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    expect(window.history.length).toBe(length + 1);

    // Back is never a no-op: it returns to the sample on the Library.
    await systemBack();
    await waitFor(() => expect(search()).toBe('?view=gallery&sample=last-tram'));
    expect(await screen.findByRole('link', { name: /Back to Library/ }, SLOW)).toBeInTheDocument();
    expect(screen.queryByTestId('studio')).toBeNull();
  });

  it('an older comic (the classic editor) has an entry of its own: Back returns to My comics, Forward reopens it', async () => {
    projectsState.list = [...projectsState.list, olderComic('k1', 'Old Lantern', NOW - 7_200_000, 'classic')];
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    const start = window.history.length;
    fireEvent.click(screen.getAllByRole('button', { name: /^Old Lantern/ })[0]);
    expect(await screen.findByTestId('classic-editor', undefined, SLOW)).toHaveTextContent('Editing k1');
    await waitFor(() => expect(search()).toBe('?view=editor&id=k1'));
    expect(window.history.length).toBe(start + 1);
    expect(window.history.state?.[NAV_STATE_KEY]).toEqual({ below: 'dashboard', comic: true });

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('classic-editor')).toBeNull());
    await findMyComics();
    expect(search()).toBe('?view=dashboard');

    await systemForward();
    expect(await screen.findByTestId('classic-editor', undefined, SLOW)).toHaveTextContent('Editing k1');
    await waitFor(() => expect(search()).toBe('?view=editor&id=k1'));
    expect(window.history.length).toBe(start + 1);

    // The editor's own Back goes back over its entry: no duplicate My comics.
    fireEvent.click(within(screen.getByTestId('classic-editor')).getByRole('button', { name: 'Back to My comics' }));
    await findMyComics();
    await waitFor(() => expect(search()).toBe('?view=dashboard'));
    expect(window.history.length).toBe(start + 1);
    expect(window.history.state?.[NAV_STATE_KEY]?.below).toBeUndefined();
  });

  it('an older comic in Page Studio: Back returns to My comics', async () => {
    projectsState.list = [...projectsState.list, olderComic('k2', 'Paper Kites', NOW - 7_200_000, 'pagestudio')];
    goTo('?view=dashboard');
    render(<App />);
    await findMyComics();
    fireEvent.click(screen.getAllByRole('button', { name: /^Paper Kites/ })[0]);
    expect(await screen.findByTestId('page-studio', undefined, SLOW)).toHaveTextContent('Page Studio on k2');
    await waitFor(() => expect(search()).toBe('?view=pagestudio&id=k2'));

    await systemBack();
    await waitFor(() => expect(screen.queryByTestId('page-studio')).toBeNull());
    await findMyComics();
    expect(search()).toBe('?view=dashboard');
  });
});
