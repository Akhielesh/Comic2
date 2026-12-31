// @vitest-environment jsdom
// An answer that a reload, another device or a lost connection left on the server comes back by itself, under the run
// it was asked with, and nothing is asked twice for it. What cannot come back keeps the part that arrived, or leaves the
// question with a way to ask it again. A message written offline is sent once, only when the person asked for that.
// Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession, ChatTurn } from '../../services/chatStorage';
import { ChatInterruptedError } from '../../services/chatErrors';
import { CONTINUE_MESSAGE } from './answerRun';

const U = '55555555-5555-4555-8555-555555555555';

interface Asked { body: { turnId?: string; runId?: string; gathered?: unknown; messages: { role: string; content: unknown }[] }; on: Record<string, (v?: unknown) => void>; resolve: (v: unknown) => void; reject: (e: unknown) => void }
const net = vi.hoisted(() => ({ streams: [] as unknown[], resumes: [] as { runId: string; on: Record<string, (v?: unknown) => void>; resolve: (v: unknown) => void; reject: (e: unknown) => void }[], stopped: [] as string[] }));
const streams = () => net.streams as Asked[];
const signIn = vi.hoisted(() => vi.fn());

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '55555555-5555-4555-8555-555555555555', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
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
  resumeChatTurn: vi.fn((runId: string, on: never) => new Promise((resolve, reject) => { net.resumes.push({ runId, on, resolve, reject }); })),
  stopChatTurn: vi.fn((runId: string) => { net.stopped.push(runId); })
}));
vi.mock('../../services/signInRequest', () => ({ requestSignIn: signIn }));
vi.mock('../../services/clientContext', () => ({ gatherClientContext: vi.fn(async () => undefined) }));
vi.mock('../../services/telemetry', () => ({ captureError: vi.fn(), captureEvent: vi.fn() }));
vi.mock('./AllowanceBanner', () => ({ AllowanceBanner: () => null }));
vi.mock('../usage/UsageMeter', () => ({ UsageMeter: () => null }));
vi.mock('../../services/supabase', async () => {
  const { createFakeChatSyncCloud, makeFakeChatSyncSupabase } = await import('../../services/chatSync.testkit');
  const fake = makeFakeChatSyncSupabase(createFakeChatSyncCloud());
  return {
    supabase: {
      ...fake,
      auth: { ...fake.auth, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }) }
    }
  };
});
vi.mock('./ChatConversation', () => ({
  ChatConversation: (props: {
    session: ChatSession;
    busy: boolean;
    onSend: (t: string, a: never[]) => void;
    onStop: () => void;
    onAnswerLast: () => void;
    onFailureAction: (turnId: string, action: string) => void;
  }) => {
    const last = props.session.turns[props.session.turns.length - 1];
    return (
      <div>
        <ol>{props.session.turns.map((t) => <li key={t.id}>{t.content}</li>)}</ol>
        <p>{props.busy ? 'busy' : 'idle'}</p>
        <button onClick={() => props.onSend('What are the tides today?', [])}>send</button>
        <button onClick={() => props.onSend(CONTINUE, [])}>continue</button>
        <button onClick={props.onStop}>stop</button>
        <button onClick={props.onAnswerLast}>ask again</button>
        {['pick-up', 'when-online', 'cancel-wait', 'sign-in', 'use-auto'].map((a) => <button key={a} onClick={() => props.onFailureAction(last.id, a)}>{a}</button>)}
      </div>
    );
  }
}));
const CONTINUE = CONTINUE_MESSAGE;

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { createEmptySession, getChatSession, listChatSessions, saveChatSession, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests, stopAllStreams } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { TurnNotKeptError } from '../../services/turnStream';

vi.setConfig({ testTimeout: 20_000 });
const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const stored = async (): Promise<ChatSession> => {
  const all = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(all).toHaveLength(1);
  return all[0];
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const open = async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
};
/** The page is gone: nothing in memory survives. */
const reload = async () => {
  cleanup();
  __resetChatStreamsForTests();
  await open();
};
const runs = new Set<string>();
const freshRun = () => {
  const id = crypto.randomUUID();
  runs.add(id);
  return id;
};
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
  act(() => { window.dispatchEvent(new Event(on ? 'online' : 'offline')); });
};
const question = (patch: Partial<ChatTurn> = {}): ChatTurn => ({ id: 'q1', role: 'user', content: 'What are the tides today?', createdAt: Date.now() - 2_000, ...patch });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  net.streams = [];
  net.resumes = [];
  net.stopped = [];
  signIn.mockClear();
  setOnline(true);
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

describe('an answer left on the server', () => {
  it('a reload in the middle picks it up under its run, and asks no model again', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    const { runId, turnId } = streams()[0].body;
    expect(runId).toBeTruthy();
    expect((await stored()).turns[0].pendingAnswer).toMatchObject({ runId, turnId });

    // The page that asked is gone; this one never looked for that run.
    const s = await stored();
    const again = freshRun();
    await saveChatSession({ ...s, turns: s.turns.map((t) => ({ ...t, pendingAnswer: { ...t.pendingAnswer!, runId: again } })) });
    await reload();
    await waitFor(() => expect(net.resumes.map((r) => r.runId)).toEqual([again]));
    expect(screen.getByText('busy')).toBeTruthy();
    await act(async () => {
      net.resumes[0].on.onResumed();
      net.resumes[0].on.onDelta('High tide is at 14:05.');
      net.resumes[0].resolve({ text: 'High tide is at 14:05.', model: 'test/model' });
    });
    await flush();
    expect(streams()).toHaveLength(1);
    const after = await stored();
    expect(after.turns.map((t) => t.content)).toEqual(['What are the tides today?', 'High tide is at 14:05.']);
    expect(after.turns[0].pendingAnswer).toBeUndefined();
    expect(after.turns[1].id).toBe(turnId);
  });

  it('what had arrived is saved while it is written, and is told again from its start', async () => {
    const run = freshRun();
    await saveChatSession(createEmptySession({ turns: [
      question({ pendingAnswer: { turnId: 'a1', runId: run, startedAt: Date.now() - 1_000 } }), { id: 'a1', role: 'assistant', content: 'High ti', createdAt: Date.now() - 1_000 }
    ] }));
    await open();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    expect(screen.getByText('High ti')).toBeTruthy();
    await act(async () => {
      net.resumes[0].on.onResumed();
      net.resumes[0].on.onDelta('High tide');
    });
    await flush();
    await waitFor(() => expect(screen.getByText('High tide')).toBeTruthy());
  });

  it('gone from the server: the part that arrived stays, and nothing is saved over a page that may still have it', async () => {
    const run = freshRun();
    await saveChatSession(createEmptySession({ turns: [
      question({ pendingAnswer: { turnId: 'a1', runId: run, startedAt: Date.now() - 1_000 } }), { id: 'a1', role: 'assistant', content: 'High ti', createdAt: Date.now() - 1_000 }
    ] }));
    await open();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    await act(async () => { net.resumes[0].reject(new TurnNotKeptError()); });
    await flush();
    expect(screen.getByText('High ti')).toBeTruthy();
    expect(screen.getByText('idle')).toBeTruthy();
    expect((await stored()).turns[0].pendingAnswer?.runId).toBe(run);
    expect(streams()).toHaveLength(0);
  });

  it('gone, with nothing of it here: the question can be asked again, on a tap', async () => {
    const run = freshRun();
    await saveChatSession(createEmptySession({ turns: [question({ pendingAnswer: { turnId: 'a1', runId: run, startedAt: Date.now() - 1_000 } })] }));
    await open();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    await act(async () => { net.resumes[0].reject(new TurnNotKeptError()); });
    await flush();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(streams()).toHaveLength(0);
    press('ask again');
    await waitFor(() => expect(streams()).toHaveLength(1));
    expect(streams()[0].body.messages).toHaveLength(1);
  });

  it('another page finished it meanwhile: its saved answer is shown', async () => {
    const run = freshRun();
    const session = createEmptySession({ turns: [question({ pendingAnswer: { turnId: 'a1', runId: run, startedAt: Date.now() - 1_000 } })] });
    await saveChatSession(session);
    await open();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    await saveChatSession({ ...(await getChatSession(session.id))!, turns: [question(), { id: 'a1', role: 'assistant', content: 'High tide is at 14:05.', createdAt: Date.now(), durationMs: 900 }], updatedAt: Date.now() });
    await act(async () => { net.resumes[0].reject(new TurnNotKeptError()); });
    await flush();
    expect(screen.getByText('High tide is at 14:05.')).toBeTruthy();
  });

  it('a connection that stayed away leaves a button, and coming back looks once more by itself', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    const { runId } = streams()[0].body;
    await act(async () => { streams()[0].reject(new ChatInterruptedError('connection-lost', { canPickUp: true })); });
    await flush();
    expect((await stored()).turns.at(-1)!.interrupted).toEqual({ kind: 'connection-lost', runId });
    press('pick-up');
    await waitFor(() => expect(net.resumes.map((r) => r.runId)).toEqual([runId]));
    await act(async () => { net.resumes[0].reject(new ChatInterruptedError('connection-lost', { canPickUp: true })); });
    await flush();
    setOnline(false);
    setOnline(true);
    await waitFor(() => expect(net.resumes).toHaveLength(2), { timeout: 5_000 });
    await act(async () => { net.resumes[1].resolve({ text: 'High tide is at 14:05.', model: 'test/model' }); });
    await flush();
    expect((await stored()).turns.at(-1)).toMatchObject({ content: 'High tide is at 14:05.' });
    expect((await stored()).turns.at(-1)!.interrupted).toBeUndefined();
    expect(streams()).toHaveLength(1);
  });

  it('an answer nobody has any more stops being offered, here and after a reload', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    await act(async () => { streams()[0].on.onDelta('High ti'); });
    await act(async () => { streams()[0].reject(new ChatInterruptedError('connection-lost', { canPickUp: true })); });
    await flush();
    expect((await stored()).turns.at(-1)!.interrupted?.runId).toBeTruthy();
    press('pick-up');
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    await act(async () => { net.resumes[0].reject(new TurnNotKeptError()); });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ content: 'High ti', interrupted: { kind: 'connection-lost', partial: true } });
    expect(last.interrupted!.runId).toBeUndefined();
    // Nothing left to look for: neither a tap nor coming back asks the server again.
    press('pick-up');
    setOnline(false);
    setOnline(true);
    await flush();
    await reload();
    await flush();
    expect(net.resumes).toHaveLength(1);
  });

  it('signing out where an answer was only joined does not stop it where it was asked', async () => {
    const run = freshRun();
    await saveChatSession(createEmptySession({ turns: [question({ pendingAnswer: { turnId: 'a1', runId: run, startedAt: Date.now() - 1_000 } })] }));
    await open();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    await act(async () => { net.resumes[0].on.onDelta('High ti'); });
    await act(async () => { stopAllStreams(); net.resumes[0].reject(new DOMException('Stopped', 'AbortError')); });
    await flush();
    expect(net.stopped).toEqual([]);
    const after = await stored();
    expect(after.turns[0].pendingAnswer?.runId).toBe(run);
    expect(after.turns.some((t) => t.stopped)).toBe(false);
  });

  it('signing out where it was asked ends it, and Stop ends a joined one', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    await act(async () => { stopAllStreams(); streams()[0].reject(new DOMException('Stopped', 'AbortError')); });
    await flush();
    expect(net.stopped).toEqual([streams()[0].body.runId]);
    const run = freshRun();
    const s = await stored();
    await saveChatSession({ ...s, turns: [question({ pendingAnswer: { turnId: 'a9', runId: run, startedAt: Date.now() } })] });
    await reload();
    await waitFor(() => expect(net.resumes).toHaveLength(1));
    press('stop');
    expect(net.stopped).toEqual([streams()[0].body.runId, run]);
    await act(async () => { net.resumes[0].reject(new DOMException('Stopped', 'AbortError')); });
  });

  it('putting the page away saves the words so far, on this device', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    await act(async () => { streams()[0].on.onDelta('High ti'); });
    await waitFor(() => expect(screen.getByText('High ti')).toBeTruthy());
    expect((await stored()).turns).toHaveLength(1);
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await flush();
    expect((await stored()).turns.map((t) => t.content)).toEqual(['What are the tides today?', 'High ti']);
  });

  it('Stop ends the run on the server too, not only its connection', async () => {
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    press('stop');
    await act(async () => { streams()[0].reject(new DOMException('Stopped', 'AbortError')); });
    await flush();
    expect(net.stopped).toEqual([streams()[0].body.runId]);
    expect((await stored()).turns[0].pendingAnswer).toBeUndefined();
  });
});

describe('going on from an answer that stopped early', () => {
  it('Continue carries what had been found, and no other message does', async () => {
    const gathered = [{ tool: 'web_search', query: 'tides', text: 'High tide 14:05.' }];
    await open();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    await act(async () => { streams()[0].resolve({ text: 'So far.', model: 'test/model', finishReason: 'steps', openTasks: [{ tool: 'get_weather' }], gathered }); });
    await flush();
    press('continue');
    await waitFor(() => expect(streams()).toHaveLength(2));
    expect(streams()[1].body.gathered).toEqual(gathered);
    await act(async () => { streams()[1].resolve({ text: 'The rest.', model: 'test/model' }); });
    await flush();
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(3));
    expect(streams()[2].body.gathered).toBeUndefined();
  });
});

describe('a message that never left the device', () => {
  const failOffline = async () => {
    await open();
    setOnline(false);
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(1));
    await act(async () => { streams()[0].reject(new Error('Failed to fetch')); });
    await flush();
  };

  it('is not sent by itself when the connection is back', async () => {
    await failOffline();
    expect((await stored()).turns.at(-1)!.failure?.kind).toBe('offline');
    setOnline(true);
    await flush();
    expect(streams()).toHaveLength(1);
  });
  it('is sent once after the person asked for that, and the wait is not saved', async () => {
    await failOffline();
    press('when-online');
    await flush();
    expect((await stored()).turns.at(-1)!.failure?.waiting).toBeUndefined();
    setOnline(true);
    await waitFor(() => expect(streams()).toHaveLength(2), { timeout: 5_000 });
    await act(async () => { streams()[1].resolve({ text: 'High tide is at 14:05.', model: 'test/model' }); });
    await flush();
    setOnline(false);
    setOnline(true);
    await flush();
    expect(streams()).toHaveLength(2);
  });
  it('two of them in one chat are both sent, one after the other', async () => {
    await failOffline();
    press('when-online');
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(2));
    await act(async () => { streams()[1].reject(new Error('Failed to fetch')); });
    await flush();
    press('when-online');
    await flush();
    setOnline(true);
    await waitFor(() => expect(streams()).toHaveLength(3), { timeout: 5_000 });
    await flush();
    expect(streams()).toHaveLength(3); // the second waits for the first one's answer
    expect(streams()[2].body.messages).toHaveLength(1);
    await act(async () => { streams()[2].resolve({ text: 'High tide is at 14:05.', model: 'test/model' }); });
    await waitFor(() => expect(streams()).toHaveLength(4));
    expect(streams()[3].body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    await act(async () => { streams()[3].resolve({ text: 'Low tide is at 20:12.', model: 'test/model' }); });
    await flush();
    expect((await stored()).turns.filter((t) => t.failure)).toEqual([]);
    expect(streams()).toHaveLength(4);
  });
  it('wait on when the connection goes again before the first one left', async () => {
    await failOffline();
    press('when-online');
    press('send');
    await waitFor(() => expect(streams()).toHaveLength(2));
    await act(async () => { streams()[1].reject(new Error('Failed to fetch')); });
    await flush();
    press('when-online');
    setOnline(true);
    await waitFor(() => expect(streams()).toHaveLength(3), { timeout: 5_000 });
    setOnline(false);
    await act(async () => { streams()[2].reject(new Error('Failed to fetch')); });
    await flush();
    expect(streams()).toHaveLength(3);
    setOnline(true);
    await waitFor(() => expect(streams()).toHaveLength(4), { timeout: 5_000 });
    expect(streams()[3].body.messages).toHaveLength(1);
    await act(async () => { streams()[3].resolve({ text: 'High tide is at 14:05.', model: 'test/model' }); });
    await waitFor(() => expect(streams()).toHaveLength(5));
    await act(async () => { streams()[4].resolve({ text: 'Low.', model: 'test/model' }); });
  });
  it('is not sent after "Do not send"', async () => {
    await failOffline();
    press('when-online');
    press('cancel-wait');
    setOnline(true);
    await flush();
    expect(streams()).toHaveLength(1);
  });
});

it('a signed-out card opens the sign-in page', async () => {
  await open();
  press('send');
  await waitFor(() => expect(streams()).toHaveLength(1));
  await act(async () => { streams()[0].reject(Object.assign(new Error('Invalid or expired token'), { status: 401, code: 'AUTH_TOKEN_EXPIRED' })); });
  await flush();
  expect((await stored()).turns.at(-1)!.failure?.kind).toBe('signed-out');
  press('sign-in');
  expect(signIn).toHaveBeenCalledTimes(1);
});
