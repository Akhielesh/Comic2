// @vitest-environment jsdom
// New comic through the real App (docs/features/simple-creation.md § Make my comic): one Make my comic makes one comic, and
// its first message goes out once, on its own, from the studio's real message box. A link that fills New comic
// (docs/ios/README.md § 3.5) makes and sends nothing. Nothing reaches the network. Synthetic words only.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from './types';

const USER = { id: 'acct-newcomic-user', email: 'maker@example.invalid', user_metadata: { display_name: 'Ada Example' }, updated_at: 'x' };
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: USER, session: null, loading: false, signOut: vi.fn(async () => undefined) }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

const NOW = Date.UTC(2026, 11, 1, 12);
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
  getPrivateProfile: vi.fn(async () => ({ id: 'acct-newcomic-user', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: 'acct-newcomic-user', username: 'ada', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'ada', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: false, leaving: false, ownsChrome: () => false })
}));
vi.mock('./components/chat/AIChatPlatform', () => ({ AIChatPlatform: () => <p>Chat open</p> }));
vi.mock('./components/chat/DictationButton', () => ({ DictationButton: () => null }));
const studio = vi.hoisted(() => ({ create: vi.fn(), send: vi.fn(async () => 'sent' as const) }));
vi.mock('./components/comicstudio/studioApi', async (orig) => ({
  ...(await orig<object>()),
  streamStudio: vi.fn(),
  fetchCaps: vi.fn(async () => null),
  peekCaps: vi.fn(() => null),
  createStudioProject: studio.create
}));
vi.mock('./components/comicstudio/comicDefaultsCache', () => ({ fetchComicDefaults: vi.fn(async () => []), forgetComicDefaults: vi.fn() }));
// The studio: its real message box on a comic that opened, and the way out.
vi.mock('./components/comicstudio/ComicStudio', async () => {
  const { StudioComposer } = await import('./components/comicstudio/conversation/StudioComposer');
  const { makeFakeStudio } = await import('./components/comicstudio/conversation/testing/fixtures');
  const fake = { ...makeFakeStudio(), send: studio.send };
  return {
    ComicStudio: ({ projectId, onBack, initialIdea, onInitialIdeaConsumed }: { projectId: string; onBack(): void; initialIdea?: never; onInitialIdeaConsumed?: never }) => (
      <div data-testid="studio">
        Studio open on {projectId}
        <button type="button" onClick={onBack}>
          Leave
        </button>
        <StudioComposer studio={fake as never} initialIdea={initialIdea} onInitialIdeaConsumed={onInitialIdeaConsumed} />
      </div>
    )
  };
});
// The two floating buttons, as App shows or hides them.
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: ({ hideLauncher }: { hideLauncher?: boolean }) => (hideLauncher ? null : <button type="button">Open assistant</button>) }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));
vi.mock('./components/feedback/FeedbackWidget', () => ({ FeedbackWidget: ({ showLauncher }: { showLauncher?: boolean }) => (showLauncher ? <button type="button">Send feedback</button> : null) }));
vi.mock('./components/DataRescue', () => ({ DataRescue: () => null }));
vi.mock('./components/ReadinessChecklist', () => ({ ReadinessChecklist: () => null }));
vi.mock('./components/common/SmartImage', () => ({ SmartImage: ({ alt }: { alt: string }) => <span aria-label={alt} /> }));
vi.mock('./components/modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));

import App from './App';
import { resetBackStack } from './components/comicstudio/mobile/backStack';
import { START_SEEDS } from './components/comicstudio/start/StorySeeds';

const SLOW = { timeout: 15_000 };
const project = (id: string, name: string): Project => ({ id, name, createdAt: NOW - 86_400_000, updatedAt: NOW, state: state() });
const box = () => screen.findByRole('textbox', { name: 'Your story' }, SLOW) as Promise<HTMLTextAreaElement>;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  projectsState.list = [project('p1', 'Salt Road')];
  studio.create.mockReset();
  studio.create.mockResolvedValue({ projectId: 'p-new', doc: {}, look: undefined });
  studio.send.mockClear();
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

describe('App: New comic', { timeout: 60_000 }, () => {
  it('Make my comic makes one comic and sends the idea once; coming back to the comic sends nothing more', async () => {
    window.history.replaceState({}, '', '/?view=dashboard#idea=A%20fox%20who%20paints');
    render(<App />);
    fireEvent.change(await box(), { target: { value: 'A fox who paints the moon' } });
    fireEvent.click(document.querySelector('[data-start-chip="feel"]')!);
    fireEvent.click(await screen.findByRole('radio', { name: /^Cozy/ }));
    fireEvent.click(screen.getByRole('button', { name: /Make my comic/ }));
    await screen.findByTestId('studio', undefined, SLOW);
    await waitFor(() => expect(studio.send).toHaveBeenCalledExactlyOnceWith('A fox who paints the moon\n\nFeel: Cozy.', { start: 'simple' }), SLOW);
    expect(studio.create).toHaveBeenCalledTimes(1);
    // Nothing is left in the message box to send by hand.
    expect(screen.getByLabelText('Message the Comic Director')).toHaveValue('');
    projectsState.list = [...projectsState.list, project('p-new', 'A fox who paints')];
    fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
    fireEvent.click(await screen.findByRole('button', { name: 'A fox who paints' }, SLOW));
    await screen.findByTestId('studio', undefined, SLOW);
    await settle();
    expect(studio.send).toHaveBeenCalledTimes(1);
  });

  it('a comic that could not be made keeps the words; Try again makes it and sends them once', async () => {
    studio.create.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    window.history.replaceState({}, '', '/?view=dashboard#idea=A%20fox%20who%20paints');
    render(<App />);
    await waitFor(async () => expect(await box()).toHaveValue('A fox who paints'), SLOW);
    fireEvent.keyDown(await box(), { key: 'Enter', ctrlKey: true });
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }, SLOW));
    await screen.findByTestId('studio', undefined, SLOW);
    await waitFor(() => expect(studio.send).toHaveBeenCalledExactlyOnceWith('A fox who paints', { start: 'simple' }), SLOW);
    expect(studio.create).toHaveBeenCalledTimes(2);
  });

  it('a link with a preset and a starter fills the box and the Look chip, and makes and sends nothing', async () => {
    window.history.replaceState({}, '', '/?view=dashboard&preset=noir-ink&starter=paper-boat');
    render(<App />);
    const words = START_SEEDS.find((s) => s.id === 'paper-boat')!.text;
    await waitFor(async () => expect(await box()).toHaveValue(words), SLOW);
    expect(screen.getByRole('button', { name: 'Look: Noir ink' })).toBeInTheDocument();
    await settle();
    expect(studio.create).not.toHaveBeenCalled();
    expect(studio.send).not.toHaveBeenCalled();
  });

  it('nothing floats over the form: the assistant and Send feedback step aside while it is open, and come back after', async () => {
    window.history.replaceState({}, '', '/?view=dashboard#idea=A%20fox%20who%20paints');
    render(<App />);
    await box();
    await settle();
    expect(screen.queryByRole('button', { name: 'Open assistant' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^(?:Back|My comics|Cancel)/ }));
    expect(await screen.findByRole('button', { name: 'Open assistant' }, SLOW)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send feedback' })).toBeInTheDocument();
  });
});
