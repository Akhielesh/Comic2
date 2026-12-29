// @vitest-environment jsdom
// code-chat-silent-rerun (the turn): a reply whose connection dropped after the server took it, or
// that came back with no answer, ends as a calm notice turn — saved, never sent back as history —
// and Retry is the person's: it re-runs the turn once (a high-thinking "no answer" retries light).
// A regenerate cut the same way shows the earlier answer again (still history), with a note.
// Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import { ChatInterruptedError, INTERRUPTED_COPY, INTERRUPTED_PARTIAL_COPY } from '../../services/chatErrors';
import { ChatMessageView } from './ChatMessageView';

const U = '55555555-5555-4555-8555-555555555555';

const net = vi.hoisted(() => ({
  streams: [] as { body: { reasoningLevel?: string; turnId?: string; messages: { role: string; content: unknown }[] }; resolve: (v: unknown) => void; reject: (e: unknown) => void }[]
}));
const telemetry = vi.hoisted(() => ({ events: [] as { eventType: string; metadata?: Record<string, unknown> }[] }));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '55555555-5555-4555-8555-555555555555', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (body: never) =>
      new Promise((resolve, reject) => {
        net.streams.push({ body, resolve, reject });
      })
  ),
  runSwarmStream: vi.fn(),
  updateChatMemory: vi.fn(async () => ({ memory: '' })),
  generateChatTitle: vi.fn(async () => ({ title: '' })),
  fetchFollowUps: vi.fn(async () => ({ suggestions: [] })),
  friendlyChatError: (e: unknown) => String((e as Error)?.message || e)
}));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({
  captureError: vi.fn((_e: unknown, ctx: { eventType: string }) => telemetry.events.push({ eventType: ctx.eventType })),
  captureEvent: vi.fn((e: { eventType: string; metadata?: Record<string, unknown> }) => telemetry.events.push(e))
}));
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
// The conversation pane: the turns, send, Retry on the last assistant turn, and the thinking level.
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: {
    session: ChatSession;
    onSend: (t: string, a: never[]) => void;
    onRegenerate: (turnId: string) => void;
    onReasoningChange: (level: 'none' | 'low' | 'medium' | 'high') => void;
  }) => {
    const lastAssistant = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
    return (
      <div>
        <ol>
          {props.session.turns.map((t) => (
            <li key={t.id} data-role={t.role} data-interrupted={t.interrupted?.kind || ''}>
              {t.content}
            </li>
          ))}
        </ol>
        <button onClick={() => props.onSend('What are the tides today?', [])}>send</button>
        <button onClick={() => props.onReasoningChange('high')}>think hard</button>
        <button onClick={() => lastAssistant && props.onRegenerate(lastAssistant.id)}>retry</button>
      </div>
    );
  }
}));

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { sendChatMessageStream } from '../../services/chatApi';

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const stored = async (): Promise<ChatSession> => {
  const all = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(all).toHaveLength(1);
  return all[0];
};
const mountAndSend = async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
  fireEvent.click(screen.getByRole('button', { name: 'send' }));
  await waitFor(() => expect(net.streams).toHaveLength(1));
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  telemetry.events = [];
  vi.mocked(sendChatMessageStream).mockClear();
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

describe('a reply that ended without an answer is a notice with Retry, never a silent re-run', () => {
  it('connection lost: one request, a saved notice turn (not history), Retry runs the turn once more', async () => {
    await mountAndSend();
    await act(async () => {
      net.streams[0].reject(new ChatInterruptedError('connection-lost'));
    });
    await flush();

    expect(sendChatMessageStream).toHaveBeenCalledTimes(1); // nothing re-ran on its own
    const s = await stored();
    const last = s.turns[s.turns.length - 1];
    expect(last).toMatchObject({ role: 'assistant', interrupted: { kind: 'connection-lost' }, content: INTERRUPTED_COPY['connection-lost'] });
    // Stored as an error turn too: out of the history, and an older app version opening this chat
    // (another tab, a cached install) shows a failed turn with Try again instead of breaking.
    expect(last.error).toBe(true);
    expect(last.notice).toBeUndefined();
    expect(telemetry.events.some((e) => e.eventType === 'chat_turn_interrupted' && e.metadata?.kind === 'connection-lost')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    // The notice is not history: the retry sends only the question.
    expect(net.streams[1].body.messages.map((m) => m.role)).toEqual(['user']);
    // The same turn id: a server still running the first attempt ends it before this one starts.
    expect(net.streams[0].body.turnId).toBeTruthy();
    expect(net.streams[1].body.turnId).toBe(net.streams[0].body.turnId);
    await act(async () => {
      net.streams[1].resolve({ text: 'High tide is at 14:05.', model: 'test/model' });
    });
    await flush();
    const after = await stored();
    expect(after.turns.map((t) => [t.role, t.content, t.interrupted?.kind ?? null, Boolean(t.error)])).toEqual([
      ['user', 'What are the tides today?', null, false],
      ['assistant', 'High tide is at 14:05.', null, false]
    ]);
  });

  it('no answer on a high-thinking turn: Retry runs once with light thinking; the chat keeps its level', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await screen.findByRole('button', { name: 'send' });
    fireEvent.click(screen.getByRole('button', { name: 'think hard' }));
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    expect(net.streams[0].body.reasoningLevel).toBe('high');
    await act(async () => {
      net.streams[0].reject(new ChatInterruptedError('no-answer', { lightRetry: true }));
    });
    await flush();
    const s = await stored();
    expect(s.turns[s.turns.length - 1].interrupted).toEqual({ kind: 'no-answer', lightRetry: true });

    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    expect(net.streams[1].body.reasoningLevel).toBe('none');
    expect((await stored()).reasoningLevel).toBe('high');
  });

  it('a regenerate cut after the server took it: the earlier answer comes back (still history), with a note', async () => {
    await mountAndSend();
    await act(async () => {
      net.streams[0].resolve({ text: 'High tide is at 14:05.', model: 'test/model' });
    });
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await act(async () => {
      net.streams[1].reject(new ChatInterruptedError('connection-lost'));
    });
    await flush();

    expect(sendChatMessageStream).toHaveBeenCalledTimes(2); // the regenerate, never a silent third
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ role: 'assistant', content: 'High tide is at 14:05.', model: 'test/model', interrupted: { kind: 'connection-lost' }, activeVariant: 0 });
    expect(last.error).toBeFalsy();
    expect(last.variants).toHaveLength(1);

    // On screen: the answer, its own Retry, and the note under it (no second Retry on the note).
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} />);
    const turnView = within(view.container);
    expect(turnView.getByText('High tide is at 14:05.')).toBeTruthy();
    expect(turnView.getByTitle('Regenerate answer')).toBeTruthy();
    expect(turnView.getByRole('status').textContent).toContain('Your earlier answer is still here.');
    expect(turnView.getByRole('status').querySelector('button')).toBeNull();
    view.unmount();

    // The earlier answer is history again: the next question is sent with it.
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    await waitFor(() => expect(net.streams).toHaveLength(3));
    expect(net.streams[2].body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('a partial answer that was cut keeps its words (the answer’s own Retry), not a notice', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    await screen.findByRole('button', { name: 'send' });
    vi.mocked(sendChatMessageStream).mockImplementationOnce(
      (body: never, opts?: { onDelta?: (c: string) => void }) =>
        new Promise((resolve, reject) => {
          net.streams.push({ body, resolve, reject });
          opts?.onDelta?.('High tide is ');
        })
    );
    fireEvent.click(screen.getByRole('button', { name: 'send' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    await act(async () => {
      net.streams[0].reject(new ChatInterruptedError('connection-lost'));
    });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last.notice).toBeUndefined();
    expect(last.content).toContain('High tide is');
    // The words are the answer's alone; that the rest didn't arrive is a note beside them, never written into them.
    expect(last.content).toBe('High tide is ');
    expect(last.interrupted).toEqual({ kind: 'connection-lost', partial: true });
    expect(last.error).toBeFalsy();
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} />);
    const note = within(view.container).getByRole('status');
    expect(note.textContent).toContain(INTERRUPTED_PARTIAL_COPY['connection-lost']);
    expect(note.textContent).not.toContain(INTERRUPTED_COPY['connection-lost']);
    expect(within(view.container).getByTitle('Regenerate answer')).toBeTruthy();
    view.unmount();
    expect(sendChatMessageStream).toHaveBeenCalledTimes(1);
    // An interruption (info), not a failure.
    expect(telemetry.events.some((e) => e.eventType === 'chat_turn_interrupted' && e.metadata?.partial === true)).toBe(true);
    expect(telemetry.events.some((e) => e.eventType === 'chat_failed')).toBe(false);
  });
});
