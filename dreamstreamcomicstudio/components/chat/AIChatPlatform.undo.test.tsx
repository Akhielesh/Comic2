// @vitest-environment jsdom
// Undo of a deleted chat gives back all of it: what another tab or device had added, how a running answer ended, and
// the message that was waiting. Real AIChatPlatform, conversation, message box, storage and sync over an in-memory
// IndexedDB and chat_sync table; the network is faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import type { FakeChatSyncCloud } from '../../services/chatSync.testkit';

const U = '88888888-8888-4888-8888-888888888888';

interface Asked { on: { onDelta: (c: string) => void; signal?: AbortSignal } }
const net = vi.hoisted(() => ({ streams: [] as unknown[] }));
const streams = () => net.streams as Asked[];
const cloud = vi.hoisted(() => ({ user: null, rows: [], upserts: [], selects: [] }) as unknown as FakeChatSyncCloud);

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '88888888-8888-4888-8888-888888888888', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', async (orig) => ({
  ...(await orig<typeof import('../../services/chatApi')>()),
  sendChatMessageStream: vi.fn((_body: never, on: Asked['on']) => new Promise((_resolve, reject) => {
    net.streams.push({ on });
    on.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  })),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] }))
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('../../services/supabase', async () => {
  const { makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(cloud);
  return {
    supabase: {
      ...fake,
      auth: { ...fake.auth, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) }
    }
  };
});

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })));
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { dismissToast, ToastHost } from '../ds/Toast';
import { createEmptySession, listChatSessions, saveChatSession, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { flushComposerDrafts } from '../../services/composerDrafts';
import { setLocalOwner } from '../../services/localOwner';

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const T0 = Date.now() - 60 * 60_000;
const exchange = (n: number, question: string, answer: string): ChatTurn[] => [
  { id: `q${n}`, role: 'user', content: question, createdAt: T0 + n * 60_000, lastRunAt: T0 + n * 60_000 },
  { id: `a${n}`, role: 'assistant', content: answer, createdAt: T0 + n * 60_000 + 1, durationMs: 10 }
];
const first = exchange(1, 'What are the tides today?', 'High tide is at 14:05.');
const second = exchange(2, 'And the wind?', 'Light, from the west.');
const said = (s: ChatSession | undefined) => s?.turns.map((t) => t.content);
const inCloud = (id: string) => cloud.rows.find((r) => r.data.id === id)?.data as unknown as ChatSession | undefined;
const stored = async (id: string) => (await listChatSessions()).find((s) => s.id === id);
const box = () => screen.getByRole('textbox', { name: /message/i }) as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const send = () => fireEvent.click(screen.getByRole('button', { name: /^send/i }));
const press = async (name: string | RegExp) => { fireEvent.click(screen.getByRole('button', { name })); await flush(); };
const remove = async (title: string) => {
  if (!screen.queryByRole('button', { name: `Options for ${title}` })) await press('Show chats');
  await press(`Options for ${title}`);
  await press('Delete');
};
const Page: React.FC = () => <AIChatPlatform onBack={() => {}} projects={[]} />;
const open = async () => {
  const view = render(<><Page /><ToastHost /></>);
  await waitFor(() => expect(box()).toBeTruthy());
  await flush();
  return view;
};

let made = 0;
/** The one chat there is. Ids of its own: a deleted id stays deleted for as long as the page is open. */
let id = '';
beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  Object.assign(cloud, { user: U, rows: [], upserts: [], selects: [] });
  net.streams = [];
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
  id = `tides-${(made += 1)}`;
  await saveChatSession(createEmptySession({ id, title: 'Tides', titleAuto: false, turns: first, updatedAt: T0 }));
  await flush();
});
afterEach(() => { act(() => dismissToast()); cleanup(); });

it('brings back what another device had added to it before the delete', async () => {
  await open();
  const at = Date.now();
  cloud.rows = [{ ...cloud.rows[0], data: { ...inCloud(id), turns: [...first, ...second], updatedAt: at } as unknown as Record<string, unknown>, updated_at: new Date(at).toISOString() }];
  await remove('Tides');
  expect(inCloud(id)).toBeUndefined();
  await press('Undo');
  const all = [...first, ...second].map((t) => t.content);
  expect(said(inCloud(id))).toEqual(all);
  expect(said(await stored(id))).toEqual(all);
  expect(screen.getByText('Light, from the west.')).toBeTruthy();
});

it('brings back what another tab had written in it before the delete', async () => {
  await open();
  const row = (await stored(id))!;
  await new Promise<void>((done) => {
    const opening = indexedDB.open('dreamstream_chat', 2);
    opening.onsuccess = () => {
      const tx = opening.result.transaction('sessions', 'readwrite');
      tx.objectStore('sessions').put({ ...row, turns: [...first, ...second], rev: 'page.other', updatedAt: Date.now() });
      tx.oncomplete = () => done();
    };
  });
  await remove('Tides');
  await press('Undo');
  const all = [...first, ...second].map((t) => t.content);
  expect(said(await stored(id))).toEqual(all);
  expect(said(inCloud(id))).toEqual(all);
  expect(screen.getByText('Light, from the west.')).toBeTruthy();
});

it('says that an answer it cut off was stopped, there and in the account', async () => {
  await open();
  type('And tomorrow?');
  send();
  await waitFor(() => expect(streams()).toHaveLength(1));
  await act(async () => { streams()[0].on.onDelta('High tide is at '); await new Promise((r) => setTimeout(r, 40)); });
  await remove('Tides');
  await press('Undo');
  expect(screen.getByText(/you stopped this answer/i)).toBeTruthy();
  for (const chat of [await stored(id), inCloud(id)]) {
    expect(chat?.turns.at(-1)).toMatchObject({ content: 'High tide is at ', stopped: true });
    expect(chat?.turns.some((t) => t.pendingAnswer)).toBe(false);
  }
});

it('puts a message that was waiting back in the box, before what was typed after it', async () => {
  await open();
  type('What should I pack?');
  send();
  await waitFor(() => expect(streams()).toHaveLength(1));
  type('And bring the big suitcase list');
  fireEvent.keyDown(box(), { key: 'Enter' });
  await waitFor(() => expect(box().value).toBe(''));
  type('ps');
  await flush();
  await remove('Tides');
  await press('Undo');
  expect(box().value).toBe('And bring the big suitcase list\n\nps');
});

it('keeps nothing of a message that was waiting when the chat is not brought back', async () => {
  await open();
  type('What should I pack?');
  send();
  await waitFor(() => expect(streams()).toHaveLength(1));
  type('And bring the big suitcase list');
  fireEvent.keyDown(box(), { key: 'Enter' });
  await waitFor(() => expect(box().value).toBe(''));
  flushComposerDrafts();
  const kept = () => Object.values({ ...sessionStorage }).join(' ');
  expect(kept()).toContain('suitcase');
  await remove('Tides');
  flushComposerDrafts();
  expect(kept()).not.toContain('suitcase');
  expect(box().value).toBe('');
});

it('leaves the chat that took its place when something was asked there after the page was left and opened again', async () => {
  const view = await open();
  await remove('Tides');
  type('A new plan for March');
  view.rerender(<ToastHost />);
  await flush();
  view.rerender(<><Page /><ToastHost /></>);
  await waitFor(() => expect(box().value).toBe('A new plan for March'));
  await flush();
  send();
  await waitFor(() => expect(streams()).toHaveLength(1));
  await press('Undo');
  const chats = await listChatSessions();
  expect(chats.map((s) => s.turns[0]?.content).sort()).toEqual(['A new plan for March', 'What are the tides today?']);
  // Both are in the list of the page that is there now.
  if (!screen.queryByRole('button', { name: 'Options for Tides' })) await press('Show chats');
  expect(screen.getByRole('button', { name: 'Options for Tides' })).toBeTruthy();
});
