// @vitest-environment jsdom
// Stopping, failing and closing the page part-way: what is left in the chat says what happened, and nothing is ever
// saved as an empty answer. Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import { ChatFailureError } from '../../services/chatErrors';
import { ChatMessageView } from './ChatMessageView';

const U = '77777777-7777-4777-8777-777777777777';

interface Opts {
  onStatus?: (e: unknown) => void;
  onMeta?: (m: unknown) => void;
  onDelta?: (c: string) => void;
  onReset?: () => void;
  onAgentStep?: (e: unknown) => void;
  onAnswerDone?: () => void;
  onAttempt?: (a: unknown) => void;
  signal?: AbortSignal;
}
const net = vi.hoisted(() => ({
  streams: [] as { body: { messages: { role: string }[] }; opts: Opts; resolve: (v: unknown) => void; reject: (e: unknown) => void }[]
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: '77777777-7777-4777-8777-777777777777', email: 'u@example.com', user_metadata: { display_name: 'U' } } })
}));
vi.mock('../../services/billing', () => ({ getAdminAccess: vi.fn(async () => ({ isAdmin: false })) }));
vi.mock('../../services/modelCatalog', async (orig) => ({
  ...(await orig<typeof import('../../services/modelCatalog')>()),
  fetchModelCatalog: vi.fn(async () => ({ models: [] }))
}));
vi.mock('../../services/chatApi', () => ({
  sendChatMessageStream: vi.fn(
    (body: never, opts: Opts) =>
      new Promise((resolve, reject) => {
        net.streams.push({ body, opts, resolve, reject });
        opts.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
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
    onStop: () => void;
    onRegenerate: (turnId: string) => void;
  }) => {
    const lastAssistant = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
    return (
      <div>
        <p data-testid="state">{props.busy ? 'busy' : 'idle'}</p>
        <ol>{props.session.turns.map((t) => <li key={t.id}>{t.content}</li>)}</ol>
        <button onClick={() => props.onSend('What are the tides today?', [])}>send</button>
        <button onClick={props.onStop}>stop</button>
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
import { __resetChatStreamsForTests, getTurnLive } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { __resetModelHealthForTests, knownModelTrouble } from '../../services/modelHealth';
import { captureError, captureEvent } from '../../services/telemetry';

const flush = async () => {
  for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
};
const frame = async () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
const stored = async (): Promise<ChatSession> => {
  const all = (await listChatSessions()).filter((s) => s.turns.length > 0);
  expect(all).toHaveLength(1);
  return all[0];
};
const mount = async () => {
  render(<AIChatPlatform onBack={() => {}} projects={[]} />);
  await screen.findByRole('button', { name: 'send' });
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const send = async (n = 1) => {
  click('send');
  await waitFor(() => expect(net.streams).toHaveLength(n));
};
const reload = async () => {
  cleanup();
  __resetChatStreamsForTests();
  await mount();
};

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  idb.reset();
  __resetChatStreamsForTests();
  __resetModelHealthForTests();
  vi.mocked(captureEvent).mockClear();
  vi.mocked(captureError).mockClear();
  net.streams = [];
  setLocalOwner(U);
  setChatSessionUser(U);
  await listChatSessions();
});
afterEach(() => cleanup());

describe('an answer the person stopped', () => {
  it('says so, keeps its words, and stays in the conversation', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].opts.onDelta?.('High tide is at '); });
    click('stop');
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ content: 'High tide is at ', stopped: true });
    expect(last.error).toBeFalsy();
    await send(2);
    expect(net.streams[1].body.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });

  it('still says who was writing, and offers the rest', async () => {
    await mount();
    await send();
    await act(async () => {
      net.streams[0].opts.onStatus?.({ phase: 'writing', model: 'fixture/mid', modelName: 'Fixture Mid' });
      net.streams[0].opts.onDelta?.('High tide is at ');
    });
    click('stop');
    await flush();
    const last = (await stored()).turns.at(-1)!;
    const onContinue = vi.fn();
    const view = within(render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} onContinue={onContinue} />).container);
    expect(view.getByText('Fixture Mid')).toBeTruthy();
    expect(view.queryByText(/did not answer|How it answered/)).toBeNull();
    fireEvent.click(view.getByRole('button', { name: 'Continue' }));
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('a second version stopped part-way leaves the first one a step back', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].resolve({ text: 'High tide is at 14:05, low tide at 20:12.', model: 'test/model' }); });
    await flush();
    click('retry');
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await act(async () => { net.streams[1].opts.onDelta?.('The tides tod'); });
    click('stop');
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ content: 'The tides tod', stopped: true, activeVariant: 1 });
    expect(last.variants?.map((v) => v.content)).toEqual(['High tide is at 14:05, low tide at 20:12.', 'The tides tod']);
    // On screen: the note, and the way back to the whole answer.
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} onSelectVariant={() => {}} />);
    expect(within(view.container).getByText('You stopped this answer.')).toBeTruthy();
    expect(within(view.container).getByText('2/2')).toBeTruthy();
  });

  it('stopped before a word: no empty bubble, a way to ask again, and nothing sent back as an answer', async () => {
    await mount();
    await send();
    click('stop');
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last.stopped).toBe(true);
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} />);
    const turn = within(view.container);
    expect(turn.getByText('You stopped this answer.')).toBeTruthy();
    expect(turn.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(turn.queryByTitle('Copy answer')).toBeNull();
    view.unmount();
    await send(2);
    expect(net.streams[1].body.messages.map((m) => m.role)).toEqual(['user', 'user']);
  });
});

describe('an answer another model had to give', () => {
  const MISSED = { provider: 'openrouter', model: 'fixture/large', modelName: 'Fixture Large', ok: false, code: 'RATE_LIMITED', ms: 200 };
  const ANSWERED = { provider: 'openrouter', model: 'fixture/mid', modelName: 'Fixture Mid', ok: true, ms: 900, ttftMs: 640 };

  it('is said once on the turn, beside the model from then on, and in the day’s record the server starts from', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].opts.onAttempt?.(MISSED); });
    expect(knownModelTrouble('fixture/large')).toBe('was too busy');
    await act(async () => {
      net.streams[0].opts.onAttempt?.(ANSWERED);
      net.streams[0].resolve({
        text: 'High tide is at 14:05.', model: 'fixture/mid', attempts: [MISSED, ANSWERED],
        notices: [{ tool: 'model_switched', level: 'warn', message: 'Fixture Large was too busy, so Fixture Mid answered instead.' }]
      });
    });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last.notices ?? []).toHaveLength(0);
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} />);
    expect(within(view.container).getByText(/Fixture Mid · Fixture Large was too busy/)).toBeTruthy();
    const turn = vi.mocked(captureEvent).mock.calls.map(([e]) => e as { eventType?: string; metadata?: Record<string, unknown> }).find((e) => e.eventType === 'chat_turn');
    expect(turn?.metadata).toMatchObject({ model: 'fixture/mid', ttftMs: 640, missed: [{ model: 'fixture/large', code: 'RATE_LIMITED' }] });
  });

  it('a model whose service is down is named in the failure and in the record', async () => {
    await mount();
    await send();
    await act(async () => {
      net.streams[0].reject(new ChatFailureError({
        code: 'MODEL_DOWN', message: 'x', retryable: true, action: 'retry', model: 'fixture/large', modelName: 'Fixture Large',
        attempts: [{ ...ANSWERED, model: 'fixture/other', ok: false, code: 'MODEL_TIMEOUT' }, { ...MISSED, code: 'MODEL_DOWN' }] as never
      }));
    });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} onFailureAction={() => {}} />);
    expect(within(view.container).getByRole('status').textContent).toContain('Fixture Large did not answer');
    const failed = vi.mocked(captureError).mock.calls.map(([, o]) => o as { eventType?: string; metadata?: Record<string, unknown> }).find((o) => o?.eventType === 'chat_failed');
    expect(failed?.metadata).toMatchObject({ code: 'MODEL_DOWN', failedModel: 'fixture/large', missed: [{ model: 'fixture/other', code: 'MODEL_TIMEOUT' }] });
    expect(failed?.metadata).not.toHaveProperty('aboutModel');
  });

  it('a model only one message could not go to is not named as unavailable, here or in the record', async () => {
    await mount();
    await send();
    const missed = { ...MISSED, code: 'MODEL_UNAVAILABLE', private: true };
    await act(async () => {
      net.streams[0].opts.onAttempt?.(missed);
      net.streams[0].reject(new ChatFailureError({ code: 'MODEL_UNAVAILABLE', message: 'x', retryable: false, action: 'switch_model', model: 'fixture/large', attempts: [missed] as never }));
    });
    await flush();
    expect(knownModelTrouble('fixture/large')).toBeNull();
    const failed = vi.mocked(captureError).mock.calls.map(([, o]) => o as { eventType?: string; metadata?: Record<string, unknown> }).find((o) => o?.eventType === 'chat_failed');
    expect(failed?.metadata).toMatchObject({ code: 'MODEL_UNAVAILABLE', aboutModel: false });
  });
});

describe('an answer that failed', () => {
  it('keeps the cause as data: the words are never the answer, and no key advice for a slow model', async () => {
    await mount();
    await send();
    await act(async () => {
      net.streams[0].reject(new ChatFailureError({
        code: 'MODEL_TIMEOUT', message: 'It timed out.', retryable: true, action: 'retry', model: 'fixture/large', modelName: 'Fixture Large'
      }));
    });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ content: '', error: true, failure: { kind: 'timeout', modelName: 'Fixture Large' } });
    const view = render(<ChatMessageView turn={last} isLast onRegenerate={() => {}} onFailureAction={() => {}} />);
    const card = within(view.container).getByRole('status');
    expect(card.textContent).toContain('Fixture Large did not answer in time');
    expect(card.textContent).not.toMatch(/key/i);
    expect(within(card).getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(within(card).getByRole('button', { name: 'Try a faster model' })).toBeTruthy();
  });

  it('part-way: the words that came stay the answer, with the card under them', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].opts.onDelta?.('Low tide is '); });
    await act(async () => { net.streams[0].reject(new Error('OpenRouter timed out after 60s')); });
    await flush();
    expect((await stored()).turns.at(-1)).toMatchObject({ content: 'Low tide is ', failure: { kind: 'timeout' } });
    expect((await stored()).turns.at(-1)!.error).toBeFalsy();
  });

  it('a failed regenerate keeps the answer it set out from', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].resolve({ text: 'High tide is at 14:05.', model: 'fixture/mid' }); });
    await flush();
    click('retry');
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await act(async () => { net.streams[1].reject(new Error('timed out')); });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last).toMatchObject({ content: 'High tide is at 14:05.', failure: { kind: 'timeout' } });
    expect(last.error).toBeFalsy();
  });

  it('an answer that finishes with nothing says so, never "(no response)"', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].resolve({ text: '', model: 'fixture/mid' }); });
    await flush();
    const last = (await stored()).turns.at(-1)!;
    expect(last.interrupted).toMatchObject({ kind: 'no-answer' });
    expect(JSON.stringify(last)).not.toContain('(no response)');
  });
});

describe('an answer that reached its length limit', () => {
  const END = { tool: 'answer_end', level: 'warn', message: 'This answer reached the length limit, so it stops early.' };
  it('says so once, with Continue, and keeps every other notice', async () => {
    await mount();
    await send();
    await act(async () => {
      net.streams[0].resolve({ text: 'Low tide is at', model: 'fixture/mid', finishReason: 'length', notices: [END, { tool: 'mcp', level: 'warn', message: 'Your server Probe did not answer.' }] });
    });
    await flush();
    const turn = (await stored()).turns.at(-1)!;
    expect(turn.finishReason).toBe('length');
    expect(turn.notices?.map((n) => n.tool)).toEqual(['mcp']);
  });

  it('keeps the notice of a server that says it no other way', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].resolve({ text: 'Low tide is at', model: 'fixture/mid', notices: [END] }); });
    await flush();
    expect((await stored()).turns.at(-1)!.notices).toHaveLength(1);
  });
});

describe('a page closed while the answer was on its way', () => {
  it('saves the question without an empty answer', async () => {
    await mount();
    await send();
    await flush();
    expect((await stored()).turns.map((t) => t.role)).toEqual(['user']);
    await reload();
    expect(screen.getByText('What are the tides today?')).toBeTruthy();
    expect(screen.getByTestId('state').textContent).toBe('idle');
  });

  it('while regenerating, saves the answer that is still there', async () => {
    await mount();
    await send();
    await act(async () => { net.streams[0].resolve({ text: 'High tide is at 14:05.', model: 'fixture/mid' }); });
    await flush();
    click('retry');
    await waitFor(() => expect(net.streams).toHaveLength(2));
    await flush();
    expect((await stored()).turns.at(-1)!.content).toBe('High tide is at 14:05.');
  });
});

describe('while an answer is on its way', () => {
  it('works from a version 1 server: the stages are read from the events it does send', async () => {
    await mount();
    await send();
    const turnId = () => [...document.querySelectorAll('li')].length;
    expect(turnId()).toBe(2);
    const { opts } = net.streams[0];
    // The live line is keyed by the turn being written; there is one.
    const live = async () => {
      const { hotSessions } = await import('../../services/chatStreams');
      const id = hotSessions()[0].turns.at(-1)!.id;
      return getTurnLive(id);
    };
    expect((await live())?.phase).toBe('preparing');
    await act(async () => { opts.onMeta?.({ model: 'fixture/mid' }); });
    expect(await live()).toMatchObject({ phase: 'asking', accepted: true });
    await act(async () => { opts.onAgentStep?.({ phase: 'start', tool: 'get_weather', round: 1, id: 'a' }); });
    expect((await live())?.phase).toBe('tools');
    await act(async () => { opts.onReset?.(); opts.onDelta?.('It is '); });
    expect((await live())?.phase).toBe('writing');
    await act(async () => { net.streams[0].resolve({ text: 'It is dry.', model: 'fixture/mid' }); });
    await flush();
    expect(await live()).toBeUndefined();
  });

  it('puts words on screen a frame at a time, and in order around a reset', async () => {
    await mount();
    await send();
    const { opts } = net.streams[0];
    await act(async () => {
      opts.onDelta?.('Let me ');
      opts.onDelta?.('look. ');
      opts.onReset?.();
      opts.onDelta?.('It is ');
      opts.onDelta?.('dry.');
    });
    await frame();
    expect(screen.getByText('It is dry.')).toBeTruthy();
    expect(screen.queryByText(/Let me/)).toBeNull();
  });
});
