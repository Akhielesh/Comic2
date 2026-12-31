// @vitest-environment jsdom
// One chat open on two devices. This page takes in what the other device added, before its next question goes out and
// before anything of its own is saved over it, also while an answer is being written here.
// Real AIChatPlatform + chatStorage + chatSync over an in-memory IndexedDB and chat_sync table; the rest is faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import type { FakeChatSyncCloud } from '../../services/chatSync.testkit';

const U = '66666666-6666-4666-8666-666666666666';

interface Asked { body: { runId?: string; turnId?: string; messages: { role: string; content: string }[] }; on: Record<string, (v?: unknown) => void>; resolve: (v: unknown) => void }
const net = vi.hoisted(() => ({ streams: [] as unknown[], resumes: [] as { runId: string; reject: (e: unknown) => void }[] }));
const streams = () => net.streams as Asked[];
const cloud = vi.hoisted(() => ({ user: null, rows: [], upserts: [], selects: [] }) as unknown as FakeChatSyncCloud);

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '66666666-6666-4666-8666-666666666666', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn((body: never, on: never) => new Promise((resolve, reject) => { net.streams.push({ body, on, resolve, reject }); })),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] })),
  friendlyChatError: (e: unknown) => String((e as Error)?.message || e)
}));
vi.mock('../../services/turnStream', async (orig) => ({
  ...(await orig<typeof import('../../services/turnStream')>()),
  resumeChatTurn: vi.fn((runId: string) => new Promise((_resolve, reject) => { net.resumes.push({ runId, reject }); })),
  stopChatTurn: vi.fn()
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
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession; busy: boolean; onSend: (t: string, a: never[]) => void; onFailureAction: (turnId: string, action: string) => void; onToggleSidebar: () => void }) => (
    <div>
      <ol>{props.session.turns.map((t) => <li key={t.id}>{t.content}</li>)}</ol>
      <p>{props.busy ? 'busy' : 'idle'}</p>
      <button onClick={() => props.onSend('And tomorrow?', [])}>send</button>
      <button onClick={props.onToggleSidebar}>show chats</button>
      <button onClick={() => props.onFailureAction(props.session.turns[props.session.turns.length - 1].id, 'pick-up')}>pick-up</button>
    </div>
  )
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { createEmptySession, listChatSessions, saveChatSession, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { TurnNotKeptError } from '../../services/turnStream';

vi.setConfig({ testTimeout: 20_000 });
const flush = async () => {
  for (let i = 0; i < 25; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const T0 = Date.now() - 60 * 60_000;
const exchange = (n: number, question: string, answer: string, at = T0 + n * 60_000): ChatTurn[] => [
  { id: `q${n}`, role: 'user', content: question, createdAt: at, lastRunAt: at },
  { id: `a${n}`, role: 'assistant', content: answer, createdAt: at + 1, durationMs: 10 }
];
const first = exchange(1, 'What are the tides today?', 'High tide is at 14:05.');
const second = exchange(2, 'And the wind?', 'Light, from the west.');
const inCloud = () => cloud.rows[0].data as unknown as ChatSession;
const shown = () => screen.getAllByRole('listitem').map((li) => li.textContent);
/** The other device saves the chat as it has it now. */
const otherDevice = (turns: ChatTurn[], at = Date.now()) => {
  const data = { ...inCloud(), turns, updatedAt: at };
  cloud.rows = [{ ...cloud.rows[0], data: data as unknown as Record<string, unknown>, updated_at: new Date(at).toISOString() }];
};
const comeBack = async () => {
  for (const on of [false, true]) {
    Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
    act(() => { window.dispatchEvent(new Event(on ? 'online' : 'offline')); });
  }
  await flush();
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  Object.assign(cloud, { user: U, rows: [], upserts: [], selects: [] });
  net.streams = [];
  net.resumes = [];
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
  await saveChatSession(createEmptySession({ title: 'Tides', turns: first, updatedAt: T0 }));
  await flush();
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
  await flush();
});
afterEach(() => cleanup());

it('coming back to the page shows what was asked elsewhere, and the next question knows of it', async () => {
  otherDevice([...first, ...second]);
  await comeBack();
  expect(shown()).toEqual([...first, ...second].map((t) => t.content));
  press('send');
  await waitFor(() => expect(streams()).toHaveLength(1));
  expect(streams()[0].body.messages.map((m) => m.content)).toEqual([...first.map((t) => t.content), ...second.map((t) => t.content), 'And tomorrow?']);
  await act(async () => { streams()[0].resolve({ text: 'High tide is at 14:52.', model: 'test/model' }); });
  await flush();
  expect(inCloud().turns).toHaveLength(6);
});

it('a page that never left asks its question, and the other device’s turns stay in the chat, here and there', async () => {
  otherDevice([...first, ...second]);
  press('send');
  await waitFor(() => expect(streams()).toHaveLength(1));
  // The save of the question met the other device's copy: it is on screen while the answer is being written.
  await act(async () => { streams()[0].on.onDelta('High tide'); });
  await waitFor(() => expect(shown()).toEqual([...first, ...second].map((t) => t.content).concat('And tomorrow?', 'High tide')));
  expect(screen.getByText('busy')).toBeTruthy();
  await act(async () => { streams()[0].resolve({ text: 'High tide is at 14:52.', model: 'test/model' }); });
  await flush();
  const all = [...first, ...second].map((t) => t.content).concat('And tomorrow?', 'High tide is at 14:52.');
  expect(shown()).toEqual(all);
  expect(inCloud().turns.map((t) => t.content)).toEqual(all);
  expect(inCloud().turns.some((t) => t.pendingAnswer)).toBe(false);
});

it('an answer this page lost and another device finished is the one that shows', async () => {
  press('send');
  await waitFor(() => expect(streams()).toHaveLength(1));
  const { ChatInterruptedError } = await import('../../services/chatErrors');
  const { turnId } = streams()[0].body;
  await act(async () => { streams()[0].on.onDelta('High ti'); });
  await act(async () => { (streams()[0] as unknown as { reject: (e: unknown) => void }).reject(new ChatInterruptedError('connection-lost', { canPickUp: true })); });
  await flush();
  // The phone picked it up and went on with another question.
  const asked = inCloud().turns.find((t) => t.content === 'And tomorrow?')!;
  otherDevice([...first, asked, { id: turnId!, role: 'assistant', content: 'High tide is at 14:52.', createdAt: Date.now(), durationMs: 900 }, ...exchange(9, 'Thanks. And Sunday?', '15:40.', Date.now())]);
  press('pick-up');
  await waitFor(() => expect(net.resumes).toHaveLength(1));
  await act(async () => { net.resumes[0].reject(new TurnNotKeptError()); });
  await flush();
  expect(shown()).toEqual([...first.map((t) => t.content), 'And tomorrow?', 'High tide is at 14:52.', 'Thanks. And Sunday?', '15:40.']);
  expect(screen.getByText('idle')).toBeTruthy();
});

it('a chat chosen in the list shows what was asked in it elsewhere, in another tab or on another device', async () => {
  cleanup();
  const winds = createEmptySession({ title: 'Winds', turns: exchange(5, 'And on Sunday?', 'Windy.'), updatedAt: T0 - 60_000 });
  await saveChatSession(winds);
  await flush();
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
  await flush();
  const choose = async (title: string) => {
    if (!screen.queryByRole('button', { name: `Options for ${title}` })) press('show chats');
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${title}`) }));
    await flush();
  };
  expect(shown()).toEqual(first.map((t) => t.content));
  // Another tab of this browser went on with it, and the phone after that.
  const row = (await listChatSessions()).find((s) => s.id === winds.id)!;
  const later = exchange(6, 'Is there a storm?', 'No storm.');
  idb.seed('dreamstream_chat', 'sessions', [{ ...row, turns: [...row.turns, ...later], updatedAt: Date.now(), rev: 'page.other.2' } as unknown as Record<string, unknown>]);
  await choose('Winds');
  expect(shown()).toEqual([...winds.turns, ...later].map((t) => t.content));
  await choose('Tides');
  expect(shown()).toEqual(first.map((t) => t.content));
  const last = exchange(7, 'And rain?', 'A little.');
  const at = Date.now() + 1_000;
  cloud.rows = cloud.rows.map((r) => ((r.data as { id?: string }).id !== winds.id ? r : {
    ...r, data: { ...r.data, turns: [...winds.turns, ...last], updatedAt: at }, updated_at: new Date(at).toISOString()
  }));
  await choose('Winds');
  expect(shown()).toEqual([...winds.turns, ...later, ...last].map((t) => t.content));
});

it('with nothing new, coming back costs one small question', async () => {
  cloud.selects = [];
  await comeBack();
  expect(cloud.selects).toEqual([{ columns: 'key, updated_at', rows: 1 }]);
});

it('a chat deleted on the other device leaves the list here, and is not sent back', async () => {
  await saveChatSession(createEmptySession({ title: 'Winds', turns: second, updatedAt: T0 - 1_000 }));
  await flush();
  const visit = async () => {
    cleanup();
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await screen.findByRole('button', { name: 'send' });
    await flush();
    press('show chats');
    await screen.findAllByText('Tides');
  };
  await visit();
  expect(screen.getAllByText('Winds').length).toBeGreaterThan(0);
  cloud.rows = cloud.rows.filter((r) => (r.data as { title?: string }).title !== 'Winds');
  await visit();
  expect(screen.queryByText('Winds')).toBeNull();
  expect(cloud.rows).toHaveLength(1);
  expect((await listChatSessions()).map((s) => s.title)).toEqual(['Tides']);
});

it('on a new device "New chat" stays open when the chats arrive', async () => {
  cleanup();
  idb.reset();
  localStorage.clear();
  sessionStorage.clear();
  setLocalOwner(U);
  let arrive = () => {};
  cloud.selectGate = new Promise((r) => { arrive = r; });
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
  press('show chats');
  fireEvent.click((await screen.findAllByRole('button', { name: /^New chat/ }))[0]);
  await flush();
  await act(async () => { arrive(); });
  cloud.selectGate = undefined;
  await flush();
  // The new chat is still the one that is open, and the chat of the other device is in the list.
  expect([...document.querySelectorAll('ol li')].map((li) => li.textContent)).toEqual([]);
  press('show chats');
  expect((await screen.findAllByText('Tides')).length).toBeGreaterThan(0);
});
