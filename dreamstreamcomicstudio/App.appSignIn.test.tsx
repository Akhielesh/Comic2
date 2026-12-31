// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://comics.dreamstreamstudio.ai/" }
// IOS-1 (Studio bridge v1, docs/features/ios-app-bridge.md): inside the DreamStream iOS app the Studio asks the app to
// sign it in (auth.handoff) only on a page that started signed out. Signing out here stays signed out: the Studio never
// asks the app to sign it straight back in, on that page or the next, until someone signs in here again. The real App on
// the comics host with the real account menu; the app's `dsBridge` handler is a stand-in, and nothing reaches the network.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const USER = { id: 'app-sign-in-user', email: 'reader@example.invalid', user_metadata: { display_name: 'Ada Example' }, updated_at: 'x' };
const auth = vi.hoisted(() => ({ user: null as unknown }));
const signOut = vi.fn(async () => {
  auth.user = null;
});
vi.mock('./contexts/AuthContext', () => ({
  useAuth: () => ({ user: auth.user, session: null, loading: false, signOut }),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));
vi.mock('./hooks/useProjectManager', () => ({
  useProjectManager: () => ({
    projects: [],
    projectsLoaded: true,
    createProject: vi.fn(),
    updateProject: vi.fn(),
    deleteProject: vi.fn(),
    duplicateProject: vi.fn(),
    getProject: () => undefined,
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
  getPrivateProfile: vi.fn(async () => ({ id: USER.id, dob: '2000-01-01' })),
  getUserProfile: vi.fn(async () => ({ id: USER.id, username: 'ada', avatar_url: null })),
  getProfileFace: vi.fn(async () => ({ username: 'ada', avatar_url: null }))
}));
vi.mock('./hooks/useMemberHint', () => ({ useMemberHint: () => undefined }));
vi.mock('./components/comicshost/useComicsHost', () => ({
  useComicsHost: () => ({ active: true, leaving: false, ownsChrome: () => false })
}));
vi.mock('./components/AccountSettings', () => ({ AccountSettings: () => <p>Settings</p> }));
vi.mock('./components/comicstudio/ComicStudio', () => ({ ComicStudio: () => <p>Studio</p> }));
vi.mock('./components/chat/AIChatPlatform', () => ({ AIChatPlatform: () => <p>Chat open</p> }));
vi.mock('./components/UniversalAssistant', () => ({ UniversalAssistant: () => null }));
vi.mock('./components/QuickFinder', () => ({ QuickFinder: () => null }));
vi.mock('./components/feedback/FeedbackWidget', () => ({ FeedbackWidget: () => null }));
vi.mock('./components/DataRescue', () => ({ DataRescue: () => null }));
vi.mock('./components/ReadinessChecklist', () => ({ ReadinessChecklist: () => null }));
vi.mock('./components/common/SmartImage', () => ({ SmartImage: ({ alt }: { alt: string }) => <span aria-label={alt} /> }));
vi.mock('./components/modals/ProjectInfoModal', () => ({ ProjectInfoModal: () => null }));
vi.mock('./components/comicstudio/studioApi', async (orig) => ({ ...(await orig<object>()), streamStudio: vi.fn() }));

import App from './App';
import { APP_SIGNED_OUT_KEY } from './services/appHost';
import { HANDOFF_STAMP_KEY, resetAppBridgeForTests } from './services/appBridge';

type Message = { id: string; type: string; [key: string]: unknown };
const sent: Message[] = [];
/** Answers a waiting auth.handoff with `denied`, as a signed-out app would. */
let refuseHandoff: () => void = () => undefined;
/** The app's `dsBridge` (WKScriptMessageHandlerWithReply): it serves auth.handoff and answers when the test says. */
const installApp = () => {
  const postMessage = (m: Message) => {
    sent.push(m);
    if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 1, actions: ['auth.handoff'] });
    return new Promise((resolve) => {
      refuseHandoff = () => resolve({ v: 1, id: m.id, status: 'denied' });
    });
  };
  (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
};
const handoffs = () => sent.filter((m) => m.type === 'auth.handoff');
/** Let the bridge's hello and anything it might ask next settle. */
const settle = async () => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
};

const SLOW = { timeout: 15_000 };

/**
 * Whether the text is ever put on the page from now on, a loader that shows for a single frame included (the added
 * nodes are read from the mutation records, so one already taken away again still counts). Returns the reader.
 */
const watchFor = (text: string): (() => boolean) => {
  let seen = false;
  const observer = new MutationObserver((records) => {
    for (const record of records) record.addedNodes.forEach((node) => (seen ||= !!node.textContent?.includes(text)));
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return () => {
    for (const record of observer.takeRecords()) record.addedNodes.forEach((node) => (seen ||= !!node.textContent?.includes(text)));
    observer.disconnect();
    return seen;
  };
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })));
  sent.length = 0;
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, '', '/');
  resetAppBridgeForTests();
  // A v1 app unless a test installs another.
  installApp();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { webkit?: unknown }).webkit;
  resetAppBridgeForTests();
  auth.user = null;
});

describe('App inside the DreamStream iOS app: the sign-in hand-off', { timeout: 30_000 }, () => {
  // First in the file: the in-app sign-in code (a lazy chunk) has not loaded yet on this page, as after a real sign-out.
  it('Sign out in the web Studio stays signed out: no hand-off on this page or the next, until someone signs in here', async () => {
    auth.user = USER;
    window.history.replaceState({}, '', '/?view=dashboard');
    const page = render(<App />);
    const trigger = await screen.findByRole('button', { name: 'Account and settings' }, SLOW);
    // The press is awaited. The page is still loading its own chunks here, and a press through React's test queue
    // that is not awaited can leave that render unfinished in the queue: the page then never updates again, and the
    // panel (a chunk of its own) never shows. That is the test queue, not the app; React warns about it by name.
    await act(async () => {
      fireEvent.click(trigger);
    });
    const dialog = await screen.findByRole('dialog', { name: 'Account and settings' }, SLOW);
    const signingIn = watchFor('Signing you in…');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(localStorage.getItem(APP_SIGNED_OUT_KEY)).toBe('1'));
    await settle();
    expect(handoffs()).toHaveLength(0);
    // The sign-in page at once: never "Signing you in…", not even while the in-app sign-in code loads.
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).not.toBeNull());
    expect(signingIn()).toBe(false);
    page.unmount();

    // The next page in this web view (the app reopened it): still signed out, still no hand-off, no stamp spent.
    resetAppBridgeForTests();
    window.history.replaceState({}, '', '/');
    const next = render(<App />);
    await settle();
    await settle();
    expect(handoffs()).toHaveLength(0);
    expect(sessionStorage.getItem(HANDOFF_STAMP_KEY)).toBeNull();
    expect(screen.queryByText('Signing you in…')).toBeNull();

    // Someone signs in here: the hold is lifted for the pages after this one.
    auth.user = USER;
    next.rerender(<App />);
    await waitFor(() => expect(localStorage.getItem(APP_SIGNED_OUT_KEY)).toBeNull());
  });

  it('a page that starts signed out asks the app once, saying so while it asks', async () => {
    auth.user = null;
    render(<App />);
    await waitFor(() => expect(handoffs()).toHaveLength(1), SLOW);
    expect(handoffs()[0]).toMatchObject({ v: 1, path: '/' });
    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    // The app says no: the Studio's own sign-in at once (a v1 app is never asked anything else), and no second ask.
    const askedAgain = watchFor('Signing you in…');
    await act(async () => {
      refuseHandoff();
    });
    await waitFor(() => expect(screen.queryByText('Signing you in…')).toBeNull());
    await waitFor(() => expect(screen.queryByRole('heading', { level: 1 })).not.toBeNull());
    expect(askedAgain()).toBe(false);
    await settle();
    expect(handoffs()).toHaveLength(1);
  });

  it('a session that ends on a page that was signed in never asks the app to sign it straight back in', async () => {
    auth.user = USER;
    window.history.replaceState({}, '', '/?view=dashboard');
    const page = render(<App />);
    await screen.findByRole('button', { name: 'Account and settings' }, SLOW);
    auth.user = null;
    page.rerender(<App />);
    await settle();
    await settle();
    expect(handoffs()).toHaveLength(0);
    expect(screen.queryByText('Signing you in…')).toBeNull();
  });
});

describe('App inside a v2 app that hosts the studio (embedded): never the studio’s own sign-in form', { timeout: 30_000 }, () => {
  /** Answers a waiting auth.required, as the app's native sign-in sheet would. */
  let answerRequired: (status: string) => void = () => undefined;
  const installV2 = (context: Record<string, unknown> = { embedded: true }) => {
    const postMessage = (m: Message) => {
      sent.push(m);
      if (m.type === 'bridge.hello') return Promise.resolve({ v: 1, id: m.id, status: 'success', version: 2, actions: ['app.context', 'auth.handoff', 'auth.required'] });
      if (m.type === 'app.context') return Promise.resolve({ v: 1, id: m.id, status: 'success', surface: 'studio', ...context });
      if (m.type === 'auth.required') return new Promise((resolve) => (answerRequired = (status) => resolve({ v: 1, id: m.id, status })));
      return Promise.resolve({ v: 1, id: m.id, status: 'denied' });
    };
    (window as unknown as { webkit?: unknown }).webkit = { messageHandlers: { dsBridge: { postMessage } } };
  };
  const required = () => sent.filter((m) => m.type === 'auth.required');
  const signInForm = () => screen.queryByRole('heading', { level: 1 });

  it('a refused hand-off asks the app to sign in natively, keeping "Signing you in…"; a cancel shows the form, once', async () => {
    installV2();
    auth.user = null;
    render(<App />);
    await waitFor(() => expect(required()).toHaveLength(1), SLOW);
    expect(handoffs()).toHaveLength(1);
    expect(required()[0]).toMatchObject({ v: 1, path: '/' });
    expect(screen.getByText('Signing you in…')).toBeInTheDocument();
    // The sign-in page never mounted while the app was asked.
    expect(signInForm()).toBeNull();
    await act(async () => {
      answerRequired('cancelled');
    });
    await waitFor(() => expect(screen.queryByText('Signing you in…')).toBeNull());
    expect(signInForm()).not.toBeNull();
    await settle();
    expect(required()).toHaveLength(1);
    expect(handoffs()).toHaveLength(1);
  });

  it('a v2 app that is not embedded keeps IOS-1: the form after the refused hand-off, nothing more asked', async () => {
    installV2({ embedded: false });
    auth.user = null;
    render(<App />);
    await waitFor(() => expect(handoffs()).toHaveLength(1), SLOW);
    await waitFor(() => expect(screen.queryByText('Signing you in…')).toBeNull());
    await settle();
    expect(required()).toHaveLength(0);
    expect(signInForm()).not.toBeNull();
  });
});
