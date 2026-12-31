// @vitest-environment jsdom
// A draft, its files and an open title editor never follow into the next chat (code-chat-draft-follows-switch): the
// real AIChatPlatform shows each chat in its own view, keyed by the chat, so switching chats in the sidebar mounts the
// next one fresh (ChatComposer.drafts.test.tsx covers each chat's own draft coming back). Deleting a chat forgets
// its draft. Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and the heavy chrome are faked.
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
// The conversation view: it remembers, in its own state, which chat it was first shown for and what was typed in it
// (as the real view keeps its title editor and composer state).
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession; onToggleSidebar: () => void; typeHere?: boolean; onTypeHereDone?: () => void }) => {
    const [firstShown] = React.useState(props.session.id);
    const [typed, setTyped] = React.useState('');
    return (
      <div>
        <button onClick={props.onToggleSidebar}>toggle sidebar</button>
        <p data-testid="showing">{props.session.id}</p>
        <p data-testid="first-shown">{firstShown}</p>
        {props.typeHere ? <button onClick={props.onTypeHereDone}>types here</button> : null}
        <input aria-label="local draft" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </div>
    );
  }
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { dismissToast, ToastHost } from '../ds/Toast';
import { createEmptySession, listChatSessions, saveChatSession, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { __reloadComposerDraftsForTests, readComposerDraft, useComposerDraft } from '../../services/composerDrafts';

const chat = (id: string, title: string, updatedAt: number): ChatSession =>
  createEmptySession({ id, title, updatedAt, turns: [{ id: `${id}-q`, role: 'user', content: title, createdAt: updatedAt }] });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
  await saveChatSession(chat('chat-a', 'Trip to Lisbon', 2_000));
  await saveChatSession(chat('chat-b', 'Birthday ideas', 1_000));
});
afterEach(() => cleanup());

const openSidebar = () => fireEvent.click(screen.getByRole('button', { name: 'toggle sidebar' }));
const pick = (title: string) => fireEvent.click(screen.getAllByRole('button', { name: new RegExp(title) })[0]);

describe('switching chats', () => {
  it('mounts the next chat’s view fresh: nothing typed or opened in one chat is in the other', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(screen.getByTestId('showing').textContent).toBe('chat-a'));
    fireEvent.change(screen.getByLabelText('local draft'), { target: { value: 'my draft for A' } });

    openSidebar();
    await act(async () => pick('Birthday ideas'));
    await waitFor(() => expect(screen.getByTestId('showing').textContent).toBe('chat-b'));
    expect(screen.getByTestId('first-shown').textContent).toBe('chat-b');
    expect((screen.getByLabelText('local draft') as HTMLInputElement).value).toBe('');
  });

  it('deleting a chat forgets its draft', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(screen.getByTestId('showing').textContent).toBe('chat-a'));
    const { useComposerDraft } = await import('../../services/composerDrafts');
    const Writer: React.FC = () => {
      const d = useComposerDraft({ owner: U, surface: 'chat', id: 'chat-b' });
      React.useEffect(() => d.setText('a draft for B'), []); // eslint-disable-line react-hooks/exhaustive-deps
      return null;
    };
    const writer = render(<Writer />);
    writer.unmount();
    expect(readComposerDraft({ owner: U, surface: 'chat', id: 'chat-b' }).text).toBe('a draft for B');

    openSidebar();
    fireEvent.click(screen.getByRole('button', { name: /options for birthday ideas/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(readComposerDraft({ owner: U, surface: 'chat', id: 'chat-b' }).text).toBe(''));
  });

  it('Undo brings a deleted chat back with its words and what was being written in it', async () => {
    // Ids of their own: a deleted id stays deleted for the whole page, so for the tests after this one too.
    await saveChatSession(chat('undo-1', 'Night train', 3_000));
    render(<><AIChatPlatform onBack={() => {}} projects={[]} /><ToastHost /></>);
    await waitFor(() => expect(showing()).toBe('undo-1'));
    typeInChat('undo-1', 'half a question');
    openSidebar();
    fireEvent.click(screen.getByRole('button', { name: /options for night train/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(showing()).toBe('chat-a'));
    await settle();
    expect((await listChatSessions()).map((s) => s.id)).toEqual(expect.not.arrayContaining(['undo-1']));

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(showing()).toBe('undo-1'));
    await settle();
    expect(screen.getByRole('button', { name: /options for night train/i })).toBeInTheDocument();
    expect((await listChatSessions()).find((s) => s.id === 'undo-1')?.turns.map((t) => t.content)).toEqual(['Night train']);
    expect(readComposerDraft({ owner: U, surface: 'chat', id: 'undo-1' }).text).toBe('half a question');
    act(() => dismissToast());
  });

  it('Undo of the last chat takes the empty one that stood in for it away again', async () => {
    idb.reset();
    await listChatSessions();
    await saveChatSession(chat('chat-only', 'The only one', 3_000));
    render(<><AIChatPlatform onBack={() => {}} projects={[]} /><ToastHost /></>);
    await waitFor(() => expect(showing()).toBe('chat-only'));
    openSidebar();
    fireEvent.click(screen.getByRole('button', { name: /options for the only one/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(showing()).not.toBe('chat-only'));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(showing()).toBe('chat-only'));
    await settle();
    expect((await listChatSessions()).map((s) => s.id)).toEqual(['chat-only']);
    act(() => dismissToast());
  });

  it('Undo brings a deleted project back with its chats in it', async () => {
    const { createChatProject, listChatProjects, saveChatProject } = await import('../../services/chatStorage');
    const project = { ...createChatProject('Holidays', 'folder', 'blue'), id: 'project-1' };
    await saveChatProject(project);
    await saveChatSession({ ...chat('chat-c', 'Packing list', 3_000), projectId: 'project-1' });
    render(<><AIChatPlatform onBack={() => {}} projects={[]} /><ToastHost /></>);
    await waitFor(() => expect(showing()).toBe('chat-c'));
    openSidebar();
    fireEvent.click(await screen.findByRole('button', { name: /options for.*holidays|holidays.*options/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await settle();
    expect(await listChatProjects()).toEqual([]);
    expect(screen.getByText('Holidays. Its chat is still in your list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await settle();
    expect((await listChatProjects()).map((p) => p.name)).toEqual(['Holidays']);
    expect((await listChatSessions()).find((s) => s.id === 'chat-c')?.projectId).toBe('project-1');
    act(() => dismissToast());
  });
});

/** What the person types in a chat's box (the real box writes the same draft: ChatComposer.drafts.test.tsx). */
const typeInChat = (id: string, text: string) => {
  const Writer: React.FC = () => {
    const d = useComposerDraft({ owner: U, surface: 'chat', id });
    React.useEffect(() => d.setText(text), []); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
  };
  render(<Writer />).unmount();
};
const showing = () => screen.getByTestId('showing').textContent ?? '';
/** Long enough for the background sync (a no-op signed out here) to merge the stored chats into the open list. */
const settle = () => act(async () => new Promise<void>((r) => setTimeout(r, 50)));

describe('New chat', () => {
  it('hands the keyboard to the new chat’s box, each time it is pressed, and to no chat that is only opened', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe('chat-a'));
    expect(screen.queryByText('types here')).toBeNull();
    // The list floats at this width: choosing something closes it.
    const press = () => {
      openSidebar();
      fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    };
    press();
    fireEvent.click(await screen.findByText('types here'));
    expect(screen.queryByText('types here')).toBeNull();
    press(); // the same empty chat
    fireEvent.click(await screen.findByText('types here'));
    openSidebar();
    await act(async () => pick('Trip to Lisbon'));
    await waitFor(() => expect(showing()).toBe('chat-a'));
    expect(screen.queryByText('types here')).toBeNull();
  });
});

describe('a new chat’s draft', () => {
  it('comes back with its chat after a visit elsewhere and after a reload (a new chat is not stored before its first message)', async () => {
    const first = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe('chat-a'));
    openSidebar();
    fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    await waitFor(() => expect(showing()).not.toBe('chat-a'));
    const fresh = showing();
    typeInChat(fresh, 'a long question for the new chat');
    await settle();
    expect(showing()).toBe(fresh);
    first.unmount(); // My comics: Chat goes away

    const second = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe(fresh));
    await settle(); // the stored chats arrive: a new chat with words in its box is kept, and stays open
    expect(showing()).toBe(fresh);
    second.unmount();

    __reloadComposerDraftsForTests();
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe(fresh));
    await settle();
    expect(showing()).toBe(fresh);
    expect(readComposerDraft({ owner: U, surface: 'chat', id: fresh }).text).toBe('a long question for the new chat');
  });

  it('a new chat left empty is not brought back: Chat opens the last stored chat', async () => {
    const first = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe('chat-a'));
    openSidebar();
    fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    await waitFor(() => expect(showing()).not.toBe('chat-a'));
    first.unmount();
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await waitFor(() => expect(showing()).toBe('chat-a'));
  });
});
