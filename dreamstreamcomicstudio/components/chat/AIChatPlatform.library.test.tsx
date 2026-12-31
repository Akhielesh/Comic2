// @vitest-environment jsdom
// The library and the chat, end to end in the page: a book used from the Library page opens a new chat with it in the
// message box; the question goes with the passages that fit it and a later one brings further ones; a marked passage
// remembers the turn it was asked in; and a finished answer hands what it found to the library.
import { Blob as NodeBlob } from 'node:buffer';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc } from '../../shared/library/types';
import type { ChatRequestMessage } from '../../apiTypes';
import type { ChatAttachment, ChatSession } from '../../services/chatStorage';

const net = vi.hoisted(() => ({ streams: [] as { body: { messages: unknown[] }; resolve: (v: unknown) => void }[], attach: [] as unknown[], item: null as unknown, found: [] as unknown[][] }));

vi.mock('../../contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: '77777777-7777-4777-8777-777777777777', email: 'u@example.com', user_metadata: {} } }) }));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({ ...(await orig<typeof import('../../services/modelCatalog')>()), fetchModelCatalog: vi.fn(async () => ({ models: [] })) }));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn((body: { messages: unknown[] }) => new Promise((resolve) => net.streams.push({ body, resolve }))),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] })),
  friendlyChatError: (e: unknown) => String(e)
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(createFakeChatSyncCloud());
  return { getAuthPersistMode: () => 'local', supabase: { ...fake, auth: { ...fake.auth, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } } };
});
vi.mock('../../services/library/fromAnswer', async (orig) => ({ ...(await orig<typeof import('../../services/library/fromAnswer')>()), keepFromAnswer: vi.fn(async (...args: unknown[]) => void net.found.push(args)) }));
vi.mock('./LibraryView', () => {
  const LibraryView = (props: { onUseReference: (file: unknown) => void; onUseInChat: (item: unknown) => void }) => (
    <>
      <button onClick={() => props.onUseReference(net.attach[0])}>use the book</button>
      <button onClick={() => props.onUseInChat(net.item)}>use the file</button>
    </>
  );
  return { LibraryView, default: LibraryView };
});
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession; seedAttachment?: { name?: string; connected?: true } | null; onToggleSidebar: () => void; onSend: (t: string, a: ChatAttachment[]) => void }) => (
    <div>
      <button onClick={props.onToggleSidebar}>sidebar</button>
      <p>turns: {props.session.turns.length}</p>
      <p>in the box: {props.seedAttachment?.name ?? 'nothing'}{props.seedAttachment?.connected ? ', from an account' : ''}</p>
      <button onClick={() => props.onSend('Why does a keel keep a boat upright?', net.attach.map((a, i) => ({ id: `a${i}`, ...(a as object) }) as ChatAttachment))}>ask</button>
      <button onClick={() => props.onSend('And how does the moon pull the water?', [])}>ask more</button>
    </div>
  )
}));

vi.stubGlobal('Blob', NodeBlob);
vi.stubGlobal('indexedDB', undefined);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { deviceStore } from '../../services/library/deviceStore';
import { GUEST } from '../../services/library/owner';
import { quoteReference, referenceFor } from '../../services/library/reference';
import { library } from '../../services/library/store';

const doc: LibraryDoc = { id: 'tide', shelf: 'book', kind: 'md', title: 'The Quiet Tide', kept: 'device', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 1, updatedAt: 1 };
const chapter = (title: string, words: string) => `# ${title}\n\n${Array.from({ length: 14 }, (_, i) => `${words} Part ${i}. ${'And so it goes on in this place for a while. '.repeat(14)}`).join('\n\n')}`;
const BOOK = [chapter('Opening', 'This is a book about the coast.'), chapter('The moon', 'The moon pulls the water towards it.'), chapter('Keels', 'A keel keeps a boat upright in wind.')].join('\n\n');

const sent = (i: number) => (net.streams[i].body.messages as ChatRequestMessage[]).filter((m) => m.role === 'user').map((m) => String(m.content));
const answer = async (i: number, more: object = {}) => {
  await act(async () => net.streams[i].resolve({ text: 'An answer.', model: 'test/model', ...more }));
  for (let n = 0; n < 20; n += 1) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  __resetChatStreamsForTests();
  net.streams.length = 0;
  net.found.length = 0;
  await deviceStore.putDoc(GUEST, doc);
  await deviceStore.putFile(GUEST, 'tide', { blob: new Blob([BOOK]), compression: 'none' }, true);
  await library.refresh();
  net.attach = [await referenceFor(doc)];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the library in a chat', () => {
  it('sends the passages that fit the question, then further ones, and hands what the answer found to the library', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'ask' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    expect(sent(0)[0]).toMatch(/^Why does a keel keep a boat upright\?\n\n\[From the person's library: The Quiet Tide\./);
    expect(sent(0)[0]).toContain('A keel keeps a boat upright in wind.');
    expect(sent(0)[0]).not.toContain('The moon pulls the water');
    const citations = [{ title: 'A paper', url: 'https://arxiv.org/abs/2101.00001' }];
    await answer(0, { citations, connectorData: true });
    expect(net.found).toEqual([[expect.objectContaining({ citations }), { chatId: expect.any(String), turnId: expect.any(String), connected: true }]]);

    fireEvent.click(screen.getByRole('button', { name: 'ask more' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    expect(sent(1)[1]).toContain('More from the person');
    expect(sent(1)[1]).toContain('The moon pulls the water');
    // What went with the first question is still there as it was sent.
    expect(sent(1)[0]).toBe(sent(0)[0]);
  });

  it('a marked passage remembers the chat and the turn it was asked in', async () => {
    const link = vi.spyOn(library, 'linkHighlight').mockResolvedValue();
    net.attach = [quoteReference(doc, { text: 'A keel keeps a boat upright in wind.', highlightId: 'h1' })];
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'ask' }));
    await waitFor(() => expect(link).toHaveBeenCalledWith('tide', 'h1', { chatId: expect.any(String), turnId: expect.any(String) }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    await answer(0);
  });

  it('"Use in a new chat" on the Library page opens one with the book in the message box', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'ask' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    await answer(0);
    if (!screen.queryByRole('button', { name: 'Library' })) fireEvent.click(screen.getByRole('button', { name: 'sidebar' }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Library' }))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'use the book' }));
    expect(await screen.findByText('in the box: The Quiet Tide')).toBeInTheDocument();
    expect(screen.getByText('turns: 0')).toBeInTheDocument();
  });

  it('a file made from a connected account keeps that mark in the chat it is used in next', async () => {
    net.item = { id: 'made:t:inbox.csv', kind: 'file', origin: 'generated', name: 'inbox.csv', url: 'data:text/csv;base64,YQ==', mimeType: 'text/csv', createdAt: 1, sessionId: 's', sessionTitle: 'Mail', connected: true };
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    if (!screen.queryByRole('button', { name: 'Library' })) fireEvent.click(await screen.findByRole('button', { name: 'sidebar' }));
    fireEvent.click((await screen.findAllByRole('button', { name: 'Library' }))[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'use the file' }));
    expect(await screen.findByText('in the box: inbox.csv, from an account')).toBeInTheDocument();
  });
});
