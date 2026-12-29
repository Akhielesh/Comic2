// @vitest-environment jsdom
// code-chat-followups-rebought (the chat): follow-up chips are fetched ONCE, right after a fresh
// answer finishes, stored on that answer and saved with the chat. A reload, a switch back or a
// reopen shows the stored chips and pays nothing; a stopped, failed or interrupted reply buys none;
// a regenerated answer buys its own once.
// Real AIChatPlatform + chatStorage over an in-memory IndexedDB, the real FollowUpChips; the network
// and the rest of the chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import { ChatInterruptedError } from '../../services/chatErrors';

const U = '66666666-6666-4666-8666-666666666666';

const net = vi.hoisted(() => ({
  streams: [] as { resolve: (v: unknown) => void; reject: (e: unknown) => void; signal?: AbortSignal; onDelta?: (c: string) => void }[],
  followUps: [] as { messages: { role: string; content: unknown }[]; source?: string }[]
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '66666666-6666-4666-8666-666666666666', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (_body: unknown, opts: { signal?: AbortSignal; onDelta?: (c: string) => void }) =>
      new Promise((resolve, reject) => {
        net.streams.push({ resolve, reject, signal: opts.signal, onDelta: opts.onDelta });
        opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      })
  ),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async (messages: { role: string; content: unknown }[], source?: string) => {
    net.followUps.push({ messages, source });
    return { suggestions: [`Follow-up ${net.followUps.length}`, '  ', `Follow-up ${net.followUps.length}`] };
  }),
  friendlyChatError: (e: unknown) => String((e as Error)?.message || e)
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
// The conversation pane with the REAL FollowUpChips under it.
vi.mock('./ChatConversation', async () => {
  const { FollowUpChips } = await import('./FollowUpChips');
  return {
    ChatConversation: (props: {
      session: ChatSession;
      busy: boolean;
      onSend: (t: string, a: never[]) => void;
      onStop: () => void;
      onRegenerate: (turnId: string) => void;
    }) => {
      const lastAssistant = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
      const firstAssistant = props.session.turns.find((t) => t.role === 'assistant');
      return (
        <div>
          <ol>
            {props.session.turns.map((t) => (
              <li key={t.id}>{t.content}</li>
            ))}
          </ol>
          <FollowUpChips session={props.session} busy={props.busy} onSend={(text) => props.onSend(text, [])} />
          <button onClick={() => props.onSend('How do tides work?', [])}>send</button>
          <button onClick={props.onStop}>stop</button>
          <button onClick={() => lastAssistant && props.onRegenerate(lastAssistant.id)}>regenerate</button>
          <button onClick={() => firstAssistant && props.onRegenerate(firstAssistant.id)}>regenerate first</button>
        </div>
      );
    }
  };
});

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { fetchFollowUps } from '../../services/chatApi';

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const stored = async (): Promise<ChatSession> => {
  const all = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(all).toHaveLength(1);
  return all[0];
};
const mount = async () => {
  const view = render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
  return view;
};
const send = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'send' }));
  await waitFor(() => expect(net.streams.length).toBeGreaterThan(0));
};
const answer = async (i: number, text: string) => {
  await act(async () => {
    net.streams[i].resolve({ text, model: 'test/model' });
  });
  await flush();
};
/** A page reload: module memory (chatStreams) is gone; only IndexedDB remains. */
const reloadPage = () => {
  cleanup();
  __resetChatStreamsForTests();
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  net.followUps = [];
  vi.mocked(fetchFollowUps).mockClear();
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

describe('follow-up chips are bought once per answer', () => {
  it('one fetch right after the answer; stored on it; a reload shows them and fetches nothing', async () => {
    await mount();
    await send();
    expect(fetchFollowUps).not.toHaveBeenCalled(); // nothing while the answer streams
    await answer(0, 'Tides come from the Moon’s pull.');

    expect(fetchFollowUps).toHaveBeenCalledTimes(1);
    // The helper saw the question and this answer.
    expect(net.followUps[0].messages.map((m) => [m.role, m.content])).toEqual([
      ['user', 'How do tides work?'],
      ['assistant', 'Tides come from the Moon’s pull.']
    ]);
    expect(await screen.findByRole('button', { name: 'Follow-up 1' })).toBeTruthy();
    const s = await stored();
    expect(s.turns.at(-1)?.followUps).toEqual(['Follow-up 1']); // cleaned: no blanks, no repeats
    expect(s.turns.at(-1)?.variants?.at(-1)?.followUps).toEqual(['Follow-up 1']);

    reloadPage();
    await mount();
    expect(await screen.findByRole('button', { name: 'Follow-up 1' })).toBeTruthy();
    await flush();
    expect(fetchFollowUps).toHaveBeenCalledTimes(1); // never again for this answer
  });

  it('a stopped reply buys no chips', async () => {
    await mount();
    await send();
    fireEvent.click(screen.getByRole('button', { name: 'stop' }));
    await flush();
    expect(fetchFollowUps).not.toHaveBeenCalled();
  });

  it('an interrupted or failed reply buys no chips', async () => {
    await mount();
    await send();
    await act(async () => {
      net.streams[0].reject(new ChatInterruptedError('connection-lost'));
    });
    await flush();
    expect(fetchFollowUps).not.toHaveBeenCalled();
  });

  it('a regenerated answer buys its own chips once; the first version keeps its own', async () => {
    await mount();
    await send();
    await answer(0, 'First answer.');
    fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await answer(1, 'Second answer.');

    expect(fetchFollowUps).toHaveBeenCalledTimes(2);
    const last = (await stored()).turns.at(-1)!;
    expect(last.variants?.map((v) => v.followUps)).toEqual([['Follow-up 1'], ['Follow-up 2']]);
    expect(last.followUps).toEqual(['Follow-up 2']);
  });

  it('chips still loading when Retry is pressed stay on their version: a stopped regenerate shows none', async () => {
    let landChips: (v: { suggestions: string[] }) => void = () => {};
    vi.mocked(fetchFollowUps).mockImplementationOnce(
      (messages, source) =>
        new Promise((resolve) => {
          net.followUps.push({ messages, source });
          landChips = resolve;
        })
    );
    await mount();
    await send();
    await answer(0, 'First answer.');
    expect(fetchFollowUps).toHaveBeenCalledTimes(1); // the chips for "First answer." are still on their way
    fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await act(async () => {
      net.streams[1].onDelta?.('A new start');
    });
    // The first answer's chips land while the regenerate streams.
    await act(async () => {
      landChips({ suggestions: ['Chip for the first answer'] });
    });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'stop' }));
    await flush();

    expect(screen.getByText('A new start')).toBeTruthy(); // the stopped partial reply stays
    expect(screen.queryByRole('button', { name: 'Chip for the first answer' })).toBeNull();
    const last = (await stored()).turns.at(-1)!;
    expect(last.followUps).toBeUndefined();
    expect(last.variants?.[0].followUps).toEqual(['Chip for the first answer']); // kept on its own version
  });

  it('regenerating an older answer buys no chips (they only ever show under the latest answer)', async () => {
    await mount();
    await send();
    await answer(0, 'First answer.');
    await send();
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await answer(1, 'Second answer.');
    expect(fetchFollowUps).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'regenerate first' }));
    await waitFor(() => expect(net.streams).toHaveLength(3));
    await answer(2, 'First answer, again.');

    expect(fetchFollowUps).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('button', { name: 'Follow-up 2' })).toBeTruthy(); // the latest answer's own chips
  });

  it('a regenerate stopped before a word leaves the answer it set out from, with its own chips, bought once', async () => {
    await mount();
    await send();
    await answer(0, 'First answer.');
    expect(await screen.findByRole('button', { name: 'Follow-up 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'regenerate' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: 'stop' }));
    await flush();
    expect(screen.getByText('First answer.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Follow-up 1' })).toBeTruthy();
    expect(fetchFollowUps).toHaveBeenCalledTimes(1);
    const last = (await stored()).turns.at(-1)!;
    expect(last.content).toBe('First answer.');
    expect(last.stopped).toBeUndefined();
  });
});
