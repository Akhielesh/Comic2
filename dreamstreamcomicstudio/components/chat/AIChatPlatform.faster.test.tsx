// @vitest-environment jsdom
// "Try a faster model" belongs to the chat it was tapped in: another chat's long answer never holds it up, and leaving
// the chat right after the tap does not lose it. Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the
// network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import type { TurnFailureAction } from './TurnNotice';

const U = '88888888-8888-4888-8888-888888888888';

interface Asked {
  body: { model?: string; messages: { role: string; content: string }[] };
  stopped: boolean;
  resolve: (v: unknown) => void;
}
const net = vi.hoisted(() => ({ streams: [] as unknown[] }));
const streams = () => net.streams as Asked[];

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '88888888-8888-4888-8888-888888888888', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => {
  const model = (id: string) => ({
    id, name: id, source: 'openrouter', contextLength: 64_000, inputModalities: ['text'], outputModalities: ['text'], supportedParameters: ['tools'],
    pricing: { promptPerToken: 0.000001, completionPerToken: 0.000002, imagePerImage: 0, requestFlat: 0 },
    isFree: false, costClass: 'paid', roles: [], costBand: 'low', drawbacks: [], possibilities: []
  });
  return {
    ...(await orig<typeof import('../../services/modelCatalog')>()),
    fetchModelCatalog: vi.fn(async () => ({ models: [model('fixture/slow'), model('fixture/quick')] }))
  };
});
vi.mock('../../services/modelSpeed', async (orig) => ({
  ...(await orig<typeof import('../../services/modelSpeed')>()),
  fetchModelSpeed: vi.fn(async () => ({ 'fixture/slow': { p50Ms: 30_000, samples: 9 }, 'fixture/quick': { p50Ms: 900, samples: 9 } }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (body: never, opts: { signal?: AbortSignal; onMeta?: (m: unknown) => void }) =>
      new Promise((resolve, reject) => {
        const asked = { body, stopped: false, resolve };
        net.streams.push(asked);
        opts.onMeta?.({ model: 'fixture/slow' });
        opts.signal?.addEventListener('abort', () => {
          asked.stopped = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
      })
  ),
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
vi.mock('./ChatModelPicker', () => ({ ChatModelPicker: () => <div>Model picker</div> }));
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
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: {
    session: ChatSession;
    busy: boolean;
    onSend: (t: string, a: never[]) => void;
    onFailureAction: (turnId: string, action: TurnFailureAction) => void;
    onStop: () => void;
    onRegenerate: (turnId: string) => void;
    onToggleSidebar: () => void;
  }) => {
    const answer = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
    return (
      <div>
        <p data-testid="state">{props.busy ? 'busy' : 'idle'}</p>
        <p data-testid="asked">{props.session.turns[0]?.content ?? ''}</p>
        <button onClick={() => props.onSend('Tides today', [])}>ask tides</button>
        <button onClick={() => props.onSend('Trains north', [])}>ask trains</button>
        <button onClick={props.onToggleSidebar}>toggle sidebar</button>
        <button onClick={() => answer && props.onFailureAction(answer.id, 'faster')}>faster</button>
        <button onClick={props.onStop}>stop</button>
        <button onClick={() => answer && props.onRegenerate(answer.id)}>retry</button>
      </div>
    );
  }
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { fetchModelSpeed } from '../../services/modelSpeed';
import { gatherClientContext } from '../../services/clientContext';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { setFreeOnly } from '../../services/freeOnlyMode';

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const click = (name: string | RegExp) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const question = (s: Asked) => s.body.messages.at(-1)?.content;
/** Pick a chat, or a new one, in the drawer (it closes itself). */
const pick = (name: string | RegExp) => {
  click('toggle sidebar');
  click(name);
};
const open = async (title: string) => {
  pick(new RegExp(title));
  await waitFor(() => expect(screen.getByTestId('asked').textContent).toBe(title));
};
/** Chat "Tides today" is slow; chat "Trains north" was asked after it, and both are being answered. */
const twoChats = async () => {
  const view = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask tides' });
  await flush();
  click('ask tides');
  await waitFor(() => expect(streams()).toHaveLength(1));
  pick('New chat');
  await flush();
  click('ask trains');
  await waitFor(() => expect(streams()).toHaveLength(2));
  return view;
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  setFreeOnly(false); // both models here are paid
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

it('asks the quicker model at once, while another chat is still being answered', async () => {
  await twoChats();
  await open('Tides today');
  click('faster');
  await flush();
  expect(streams()).toHaveLength(3);
  expect(streams()[0].stopped).toBe(true);
  expect(streams()[1].stopped).toBe(false);
  expect(streams()[2].body.model).toBe('fixture/quick');
  expect(question(streams()[2])).toBe('Tides today');
});

it('two quick taps ask one quicker model, once, and its answer is the one that lands', async () => {
  const speeds = vi.mocked(fetchModelSpeed);
  const report = await speeds();
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask tides' });
  await flush();
  click('ask tides');
  await waitFor(() => expect(streams()).toHaveLength(1));
  // The second tap's look-up ends after the first tap's run has begun.
  let late!: (v: typeof report) => void;
  let looks = 0;
  speeds.mockImplementation(() => {
    looks += 1;
    return looks === 1 ? Promise.resolve(report) : new Promise((resolve) => { late = resolve; });
  });
  click('faster');
  click('faster');
  await flush();
  late?.(report);
  speeds.mockImplementation(async () => report);
  await flush();
  expect(streams()).toHaveLength(2);
  expect(streams()[1].stopped).toBe(false);
  await act(async () => { streams()[1].resolve({ text: 'High tide is at 14:05.', model: 'fixture/quick' }); });
  await flush();
  const [tides] = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(tides.turns[1]).toMatchObject({ content: 'High tide is at 14:05.', model: 'fixture/quick' });
  expect(tides.turns[1].stopped).toBeFalsy();
});

it('an answer that lands while a quicker model is looked for is left alone', async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask tides' });
  await flush();
  click('ask tides');
  await waitFor(() => expect(streams()).toHaveLength(1));
  let speeds!: (v: Record<string, { p50Ms: number; samples: number }>) => void;
  vi.mocked(fetchModelSpeed).mockImplementationOnce(() => new Promise((resolve) => { speeds = resolve; }));
  click('faster');
  await act(async () => { streams()[0].resolve({ text: 'High tide is at 14:05.', model: 'fixture/slow' }); });
  await flush();
  await act(async () => { speeds({ 'fixture/slow': { p50Ms: 30_000, samples: 9 }, 'fixture/quick': { p50Ms: 900, samples: 9 } }); });
  await flush();
  expect(streams()).toHaveLength(1);
  expect(screen.getByTestId('state').textContent).toBe('idle');
});

it('a run stopped while it was still being prepared never touches the one asked after it', async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask tides' });
  await flush();
  click('ask tides');
  await waitFor(() => expect(streams()).toHaveLength(1));
  await act(async () => { streams()[0].resolve({ text: 'First.', model: 'fixture/slow' }); });
  await flush();
  // Asked again, stopped before its request had left, and asked once more at once.
  let ready!: () => void;
  vi.mocked(gatherClientContext).mockImplementationOnce(() => new Promise((resolve) => { ready = () => resolve(undefined as never); }));
  click('retry');
  click('stop');
  click('retry');
  await waitFor(() => expect(streams()).toHaveLength(2));
  await act(async () => { ready(); });
  await flush();
  expect(screen.getByTestId('state').textContent).toBe('busy');
  const live = streams().find((s, i) => i > 0 && !s.stopped)!;
  await act(async () => { live.resolve({ text: 'Second.', model: 'fixture/slow' }); });
  await flush();
  const [tides] = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(tides.turns[1]).toMatchObject({ content: 'Second.' });
  expect(tides.turns[1].stopped).toBeFalsy();
  expect(tides.turns[1].variants?.map((v) => v.content)).toEqual(['First.', 'Second.']);
});

it('still happens when the person opens another chat right after the tap', async () => {
  await twoChats();
  await open('Tides today');
  click('faster');
  pick(/Trains north/);
  await flush();
  expect(screen.getByTestId('asked').textContent).toBe('Trains north');
  expect(streams()).toHaveLength(3);
  expect(question(streams()[2])).toBe('Tides today');
  await act(async () => { streams()[2].resolve({ text: 'High tide is at 14:05.', model: 'fixture/quick' }); });
  await flush();
  const tides = (await listChatSessions()).find((s) => s.turns[0]?.content === 'Tides today');
  expect(tides?.turns).toHaveLength(2);
  expect(tides?.turns[1]).toMatchObject({ content: 'High tide is at 14:05.', model: 'fixture/quick' });
});

it('waits for the answer it stopped when that one was started before the chat view was reopened', async () => {
  const first = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'ask tides' });
  await flush();
  click('ask tides');
  await waitFor(() => expect(streams()).toHaveLength(1));
  first.unmount();
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'faster' });
  await flush();
  click('faster');
  await flush();
  expect(streams()).toHaveLength(2);
  await act(async () => { streams()[1].resolve({ text: 'High tide is at 14:05.', model: 'fixture/quick' }); });
  await flush();
  const tides = (await listChatSessions()).find((s) => s.turns[0]?.content === 'Tides today');
  expect(tides?.turns[1]).toMatchObject({ content: 'High tide is at 14:05.' });
  expect(tides?.turns[1].stopped).toBeFalsy();
});
