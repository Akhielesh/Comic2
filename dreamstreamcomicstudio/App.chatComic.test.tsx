// @vitest-environment jsdom
// dr-chatlink: the App's side of Chat's comic cards. "Open in Comic Studio" on an idea card fills in New comic for this
// account (comicIdeaDraft's sessionStorage, never the URL) and opens it as the comic workspace on the main host; "Open"
// on a status card opens the person's own comic, and an id that is not theirs is refused. The real App, signed in, on
// the main host, with the real My comics frame and the real New comic screen; Chat is a stand-in whose two buttons send
// the same requests its cards send. Nothing reaches the network. Synthetic comics only.
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComicState, Project } from './types';

const USER = { id: 'acct-chatlink-user', email: 'maker@example.invalid', user_metadata: { display_name: 'Ada Example' }, updated_at: 'x' };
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
  getPrivateProfile: vi.fn(async () => ({ id: 'acct-chatlink-user', dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: 'acct-chatlink-user', username: 'ada', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'ada', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
// The main host: the dashboard is the comic workspace only because a chat idea asked for New comic.
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: false, leaving: false, ownsChrome: () => false })
}));
// Chat: a stand-in whose buttons send exactly what ComicIdeaCard and ComicStatusCard send, and show whether the App
// answered (the cards say "open it from your chat" when nothing does).
vi.mock('./components/chat/AIChatPlatform', async () => {
  const { comicIdeaSeedText, requestComicFromChat } = await import('./services/chatComicLink');
  const Chat = () => {
    const [answer, setAnswer] = React.useState('');
    const idea = { title: 'Moon Fox', logline: 'A fox chases the moon across a frozen lake.', format: 'Storybook', look: 'Ink wash', cast: [{ name: 'Wren', role: 'the fox' }] };
    return (
      <div data-testid="chat">
        <button type="button" onClick={() => setAnswer(String(requestComicFromChat({ kind: 'idea', name: idea.title, idea: comicIdeaSeedText(idea) })))}>
          Open “Moon Fox” in Comic Studio
        </button>
        <button type="button" onClick={() => setAnswer(String(requestComicFromChat({ kind: 'open', id: 'not-theirs' })))}>
          Open someone else’s comic
        </button>
        <button type="button" onClick={() => setAnswer(String(requestComicFromChat({ kind: 'open', id: 'p1' })))}>
          Open Salt Road
        </button>
        <output data-testid="answer">{answer}</output>
      </div>
    );
  };
  return { AIChatPlatform: Chat };
});
vi.mock('./components/comicstudio/ComicStudio', () => ({
  ComicStudio: ({ projectId }: { projectId: string }) => <div data-testid="studio">Studio open on {projectId}</div>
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
import { resetBackStack } from './components/comicstudio/mobile/backStack';
import { CHAT_IDEA_LEAD } from './services/chatComicLink';

const SLOW = { timeout: 15_000 };
const project = (id: string, name: string, at: number): Project => ({ id, name, createdAt: at - 86_400_000, updatedAt: at, state: state() });
const openChat = async () => {
  window.history.pushState({}, '', '/?view=chat');
  render(<App />);
  await screen.findByTestId('chat', undefined, SLOW);
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  projectsState.list = [project('p1', 'Salt Road', NOW)];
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

describe('App: Chat’s comic cards open Comic Studio', { timeout: 40_000 }, () => {
  it('an idea card fills in New comic (title and idea) as the comic workspace, never through the URL', async () => {
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: 'Open “Moon Fox” in Comic Studio' }));
    const idea = (await screen.findByRole('textbox', { name: 'Your story' }, SLOW)) as HTMLTextAreaElement;
    expect(idea.value.startsWith(`${CHAT_IDEA_LEAD} A fox chases the moon across a frozen lake.`)).toBe(true);
    // The card's look is the Look chip, not a line in the box.
    expect(idea.value).not.toContain('Look:');
    expect(screen.getByRole('button', { name: 'Look: Ink wash' })).toBeTruthy();
    expect((screen.getByLabelText(/Comic name/) as HTMLInputElement).value).toBe('Moon Fox');
    expect(screen.queryByTestId('chat')).toBeNull();
    // Nothing was created, and the idea never rode the address bar.
    expect(window.location.search).not.toMatch(/fox|moon|idea/i);
  });

  it('an open request for a comic that is not theirs is refused (the card says where to open it); their own opens', async () => {
    await openChat();
    fireEvent.click(screen.getByRole('button', { name: 'Open someone else’s comic' }));
    expect(screen.getByTestId('answer').textContent).toBe('false');
    expect(screen.getByTestId('chat')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Salt Road' }));
    expect(await screen.findByText('Studio open on p1', undefined, SLOW)).toBeTruthy();
  });

  it('words already typed in New comic stay when a chat idea comes in', async () => {
    sessionStorage.setItem(`comicstudio.new-idea.${USER.id}`, JSON.stringify({ name: 'My own title', idea: 'Half an idea of my own' }));
    await openChat();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open “Moon Fox” in Comic Studio' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Open “Moon Fox” in Comic Studio' }));
    const idea = (await screen.findByRole('textbox', { name: 'Your story' }, SLOW)) as HTMLTextAreaElement;
    expect(idea.value.startsWith(CHAT_IDEA_LEAD)).toBe(true);
    expect(idea.value.endsWith('Half an idea of my own')).toBe(true);
    expect((screen.getByLabelText(/Comic name/) as HTMLInputElement).value).toBe('My own title');
  });
});
