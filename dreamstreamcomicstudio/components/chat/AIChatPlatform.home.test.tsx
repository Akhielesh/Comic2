// @vitest-environment jsdom
// Home writes in a new chat, never in the one that was open: the real AIChatPlatform with the real Home and message box
// over an in-memory IndexedDB. The network and the conversation view are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';

const U = '55555555-5555-4555-8555-555555555555';

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '55555555-5555-4555-8555-555555555555', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(() => new Promise(() => undefined)),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  friendlyChatError: (e: unknown) => String(e)
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../../services/recipes', () => ({ runRecipe: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(createFakeChatSyncCloud());
  return {
    supabase: {
      ...fake,
      auth: {
        ...fake.auth,
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } })
      }
    }
  };
});
vi.mock('./GalleryStudio', () => ({ default: undefined, GalleryStudio: () => <h1>Gallery</h1> }));
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession }) => <p data-testid="showing">{`${props.session.id}|${props.session.turns.map((t) => t.content).join('/')}`}</p>
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { createEmptySession, listChatSessions, saveChatSession, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { __resetComposerDraftsForTests } from '../../services/composerDrafts';

const chat = (id: string, title: string, updatedAt: number): ChatSession =>
  createEmptySession({ id, title, updatedAt, turns: [{ id: `${id}-q`, role: 'user', content: title, createdAt: updatedAt }, { id: `${id}-r`, role: 'assistant', content: 'Fine', createdAt: updatedAt }] });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  __resetComposerDraftsForTests();
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
  await saveChatSession(chat('chat-a', 'Trip to Lisbon', Date.now() - 60_000));
  window.history.replaceState(null, '', '/?cview=home');
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const box = () => screen.findByRole('textbox', { name: 'Message the model' }) as Promise<HTMLTextAreaElement>;
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 50)));

describe('Home', () => {
  it('on a phone Settings, opened from the chat list, closes the list first: it would open behind it', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await box();
    fireEvent.click(screen.getAllByRole('button', { name: /^Show (chats|sidebar)$/ })[0]);
    fireEvent.click(await screen.findByTitle('Account, theme and settings'));
    fireEvent.click(screen.getByRole('button', { name: 'Chat settings' }));
    expect(await screen.findByText('Things the AI remembers about you', { exact: false })).toBeInTheDocument();
    expect(screen.queryByTitle('Account, theme and settings')).toBeNull();
  });

  it('sends the first message of a new chat, and leaves the chat that was open as it was', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    const el = await box();
    await settle(); // the background merge keeps Home's blank chat
    fireEvent.change(el, { target: { value: 'What should I cook?' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })));
    const shown = (await screen.findByTestId('showing')).textContent ?? '';
    expect(shown).toMatch(/\|What should I cook\?/);
    expect(shown).not.toMatch(/^chat-a\|/);
    const kept = (await listChatSessions()).find((s) => s.id === 'chat-a');
    expect(kept?.turns.map((t) => t.content)).toEqual(['Trip to Lisbon', 'Fine']);
  });

  it('opens the chat a card names', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await box();
    fireEvent.click(screen.getByRole('button', { name: /Trip to Lisbon.*You left this/ }));
    await waitFor(() => expect(screen.getByTestId('showing').textContent).toMatch(/^chat-a\|/));
  });

  it('visiting Home and leaving without a word adds no chat', async () => {
    const view = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await box();
    await settle();
    view.unmount();
    expect((await listChatSessions()).map((s) => s.id)).toEqual(['chat-a']);
  });

  it('the search box opens the Gallery, for a person who is no admin', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await box();
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    const search = await screen.findByRole('combobox');
    fireEvent.change(search, { target: { value: 'gallery' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(await screen.findByRole('heading', { name: 'Gallery' })).toBeInTheDocument();
  });
});
