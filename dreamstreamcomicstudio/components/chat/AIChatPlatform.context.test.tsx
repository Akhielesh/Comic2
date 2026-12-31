// @vitest-environment jsdom
// A long chat in the real chat view: what its next question sends, what the answer teaches it about its size, and the
// summary that is written afterwards. Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and
// chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatCompactRequest, ChatRequest } from '../../apiTypes';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import type { ChatContextControls } from './context/compactor';

const U = '99999999-9999-4999-8999-999999999999';
const net = vi.hoisted(() => ({ asked: [] as unknown[], compacted: [] as unknown[], answer: {} as Record<string, unknown> }));
const asked = () => net.asked as ChatRequest[];
const compacted = () => net.compacted as ChatCompactRequest[];

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '99999999-9999-4999-8999-999999999999', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(async (body: unknown) => {
    net.asked.push(JSON.parse(JSON.stringify(body)));
    return { text: 'The gate is painted green.', model: 'fixture/large', ...net.answer };
  }),
  compactChatMessages: vi.fn(async (body: { messages: unknown[] }) => {
    net.compacted.push(body);
    return { text: `- Record of ${body.messages.length} messages.`, madeBy: 'model', model: 'fixture/small' };
  }),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] })),
  friendlyChatError: (e: unknown) => String((e as Error)?.message || e)
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('../../services/recipes', () => ({ runRecipe: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('./ChatModelPicker', () => ({ ChatModelPicker: () => null }));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(createFakeChatSyncCloud());
  return {
    supabase: { ...fake, auth: { ...fake.auth, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) } }
  };
});
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: { session: ChatSession; busy: boolean; contextControls: ChatContextControls; onSend: (t: string, a: never[]) => void; onEditUserMessage: (turnId: string, text: string) => void }) => (
    <div>
      <p data-testid="state">{props.busy ? 'busy' : 'idle'}</p>
      <p data-testid="turns">{props.session.turns.length}</p>
      <button onClick={() => props.onSend('What colour is the gate?', [])}>ask</button>
      <button onClick={() => props.contextControls.pin(props.session.id, 't1', true)}>keep</button>
      <button onClick={() => props.onEditUserMessage('t4', 'A changed question.')}>edit an old one</button>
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

vi.setConfig({ testTimeout: 60_000 });
const LATER = { timeout: 20_000 };
const talk = (n: number): ChatTurn[] => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, role: i % 2 ? 'assistant' as const : 'user' as const, content: `Line ${i} about the wall.`, createdAt: 1_000 + i }));
const stored = async () => (await listChatSessions()).find((s) => s.id === 'wall')!;
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const open = async (turns: number) => {
  await saveChatSession({ ...createEmptySession({ id: 'wall', title: 'Wall' }), turns: talk(turns), updatedAt: Date.now() });
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await waitFor(() => expect(screen.getByTestId('turns').textContent).toBe(String(turns)), LATER);
};
const ask = async () => {
  const before = asked().length;
  click('ask');
  await waitFor(() => expect(asked()).toHaveLength(before + 1), LATER);
  await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('idle'), LATER);
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.asked = [];
  net.compacted = [];
  net.answer = {};
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

it('a chat past forty messages is summed up after the answer, and the next question reads the summary in front', async () => {
  await open(42);
  click('keep');
  await ask();
  // No summary yet: every message goes, and the server makes a record of the oldest with the kept one whole.
  expect(asked()[0].contextSummary).toBeUndefined();
  expect(asked()[0].messages).toHaveLength(43);
  expect(asked()[0].messages.filter((m) => m.pinned).map((m) => m.content)).toEqual(['Line 1 about the wall.']);
  await waitFor(() => expect(compacted()).toHaveLength(1), LATER);
  await waitFor(async () => expect((await stored()).context?.summary).toBeTruthy(), LATER);
  const { summary } = (await stored()).context!;
  expect((await stored()).turns).toHaveLength(44);

  await ask();
  const [, next] = asked();
  expect(next.contextSummary).toEqual({ text: summary!.text, turns: summary!.turns });
  expect(next.messages[0]).toMatchObject({ content: 'Line 1 about the wall.', pinned: true });
  expect(next.messages).toHaveLength(1 + 45 - summary!.turns);
  // The summary does its work: this answer asked for no other.
  expect(compacted()).toHaveLength(1);

  // An older question is changed: the chat goes on from there, and the summary of what followed no longer counts.
  click('edit an old one');
  await waitFor(() => expect(asked()).toHaveLength(3), LATER);
  expect(asked()[2].contextSummary).toBeUndefined();
  expect(asked()[2].messages.at(-1)!.content).toBe('A changed question.');
});

it('an answer that says how big it was is remembered with the chat; a short chat asks for nothing more', async () => {
  net.answer = {
    context: { model: 'fixture/large', size: 64_000, parts: { instructions: 4_000, tools: 6_000, memory: 0, summary: 0, messages: 100, files: 0 }, answerTokens: 8_192, reportedTokens: 12_000 }
  };
  await open(4);
  await ask();
  await waitFor(async () => expect((await stored()).context?.measured).toMatchObject({ model: 'fixture/large', size: 64_000, tools: 6_000 }), LATER);
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  expect(compacted()).toHaveLength(0);
});
