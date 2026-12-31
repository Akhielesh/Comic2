// @vitest-environment jsdom
// code-chat-silent-rerun (the turn): a reply whose connection dropped after the server took it, or
// that came back with no answer, ends as a calm notice turn — saved, never sent back as history —
// and Retry is the person's: it re-runs the turn once (a high-thinking "no answer" retries light).
// A regenerate cut the same way shows the earlier answer again (still history), with a note.
// Retry on a turn that was cut off in the middle of repository work goes on with that work.
// Real AIChatPlatform + chatStorage over an in-memory IndexedDB; the network and chrome are faked.
import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createFakeIndexedDb } from '../../tests/fakeIndexedDb';
import type { ChatSession } from '../../services/chatStorage';
import { ChatInterruptedError, INTERRUPTED_COPY, INTERRUPTED_PARTIAL_COPY } from '../../services/chatErrors';
import { ChatMessageView } from './ChatMessageView';

const U = '55555555-5555-4555-8555-555555555555';

interface StreamOptions {
  onDelta?: (chunk: string) => void;
  onArtifact?: (event: { key: string; round: number; index: number; artifact: unknown }) => void;
}
const net = vi.hoisted(() => ({
  streams: [] as {
    body: { reasoningLevel?: string; turnId?: string; messages: { role: string; content: unknown; connectorData?: boolean }[]; attachments?: { name: string }[] };
    opts: StreamOptions;
    resolve: (v: unknown) => void;
    reject: (e: unknown) => void;
  }[]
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
    (body: never, opts: never) =>
      new Promise((resolve, reject) => {
        net.streams.push({ body, opts, resolve, reject });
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
// The conversation pane: the turns, send, Stop, Retry on the last assistant turn, and the thinking level.
vi.mock('./ChatConversation', async (original) => ({
  CONTINUE_MESSAGE: (await original<typeof import('./ChatConversation')>()).CONTINUE_MESSAGE,
  ChatConversation: (props: {
    session: ChatSession;
    onSend: (t: string, a: unknown[]) => void;
    onStop: () => void;
    onRegenerate: (turnId: string) => void;
    onReasoningChange: (level: 'none' | 'low' | 'medium' | 'high') => void;
  }) => {
    const lastAssistant = [...props.session.turns].reverse().find((t) => t.role === 'assistant');
    return (
      <div>
        <ol>
          {props.session.turns.map((t) => (
            <li key={t.id} data-role={t.role} data-interrupted={t.interrupted?.kind || ''} data-cards={(t.artifacts ?? []).map((a) => a.type).join(' ')}>
              {t.content}
            </li>
          ))}
        </ol>
        <button onClick={() => props.onSend('What are the tides today?', [])}>send</button>
        <button onClick={() => props.onSend('Match this picture and this list', files)}>send files</button>
        <button onClick={() => props.onStop()}>stop</button>
        <button onClick={() => props.onReasoningChange('high')}>think hard</button>
        <button onClick={() => lastAssistant && props.onRegenerate(lastAssistant.id)}>retry</button>
      </div>
    );
  }
}));

const files = vi.hoisted(() => [
  { id: 'a1', name: 'look.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAAA', kind: 'image' },
  { id: 'a2', name: 'list.csv', mimeType: 'text/csv', dataUrl: 'data:text/csv;base64,YSxi', kind: 'document' }
]);

const idb = createFakeIndexedDb();
vi.stubGlobal('indexedDB', idb);
afterAll(() => vi.unstubAllGlobals());

import { AIChatPlatform } from './AIChatPlatform';
import { listChatSessions, setChatSessionUser } from '../../services/chatStorage';
import { __resetChatStreamsForTests } from '../../services/chatStreams';
import { setLocalOwner } from '../../services/localOwner';
import { sendChatMessageStream } from '../../services/chatApi';
import { CONTINUE_MESSAGE } from './ChatConversation';
import { shownGithubCards } from './artifacts/githubCards';
import { repoTurn } from '../../server/src/ai/chatIntent';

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
    expect(turnView.getByTitle('Retry answer')).toBeTruthy();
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
          net.streams.push({ body, opts: {}, resolve, reject });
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
    expect(within(view.container).getByTitle('Retry answer')).toBeTruthy();
    view.unmount();
    expect(sendChatMessageStream).toHaveBeenCalledTimes(1);
    // An interruption (info), not a failure.
    expect(telemetry.events.some((e) => e.eventType === 'chat_turn_interrupted' && e.metadata?.partial === true)).toBe(true);
    expect(telemetry.events.some((e) => e.eventType === 'chat_failed')).toBe(false);
  });
});

describe('Retry on a turn that was cut off in the middle of repository work', () => {
  const BRANCH = 'dreamstream/checkout';
  const workspace = (sha: string, path: string) => ({
    type: 'github_workspace',
    data: { connectionId: 'c1', repo: 'octo/shop', branch: BRANCH, baseBranch: 'main', commit: { sha: sha.repeat(40), message: 'Work' }, changes: [{ path, status: 'added' }] }
  });
  const run = (runId: string, status: string) => ({ type: 'github_run', data: { connectionId: 'c1', repo: 'octo/shop', runId, branch: BRANCH, status, commands: ['npm test'], steps: [] } });
  const soFar = (sha: string, run?: string) => `Stopped before finishing. Work so far in octo/shop: branch ${BRANCH} (from main), commit ${sha.repeat(7)}${run ? `, ${run}` : ''}.`;
  const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' });

  const show = async (at: number, ...cards: unknown[]) => {
    await act(async () => cards.forEach((artifact, index) => net.streams[at].opts.onArtifact?.({ key: `${at}:${index}`, round: 1, index, artifact })));
  };
  const say = async (at: number, words: string) => {
    await act(async () => net.streams[at].opts.onDelta?.(words));
  };
  const stop = async (at: number) => {
    fireEvent.click(screen.getByRole('button', { name: 'stop' }));
    await act(async () => net.streams[at].reject(abort()));
    await flush();
  };
  const lose = async (at: number, error: unknown = new ChatInterruptedError('connection-lost')) => {
    await act(async () => net.streams[at].reject(error));
    await flush();
  };
  const retry = async (request: number) => {
    fireEvent.click(screen.getByRole('button', { name: 'retry' }));
    await waitFor(() => expect(net.streams).toHaveLength(request + 1));
    return net.streams[request].body.messages;
  };
  const last = async () => (await stored()).turns.at(-1)!;
  const cardsOnScreen = () => [...document.querySelectorAll('li[data-role="assistant"]')].at(-1)!.getAttribute('data-cards');
  const QUESTION = { role: 'user', content: 'What are the tides today?' };
  const goOn = (line: string) => [QUESTION, { role: 'assistant', content: line, connectorData: true }, { role: 'user', content: CONTINUE_MESSAGE }];

  it.each([
    ['the connection dropped', () => lose(0)],
    ['the turn failed', () => lose(0, new Error('It broke.'))],
    ['the person stopped it', () => stop(0)]
  ])('%s: the request says where the work stood and asks to go on', async (_, end) => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'), run('run1', 'failed'));
    await end();
    const messages = await retry(1);
    expect(messages).toEqual(goOn(soFar('a', 'run run1: failed')));
    // The server reads the same request as repository work, and the turn keeps its id.
    expect(repoTurn({ text: CONTINUE_MESSAGE, history: messages.slice(0, -1), linked: true })).toBe('work');
    expect(net.streams[1].body.turnId).toBe(net.streams[0].body.turnId);
  });

  it('the words it had written come first', async () => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'));
    await say(0, 'The form is in.');
    await stop(0);
    expect(await retry(1)).toEqual(goOn(`The form is in.\n\n${soFar('a')}`));
  });

  it('the branch and the run stay on screen while it goes on, and with the finished answer', async () => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'), run('run1', 'failed'));
    await lose(0);
    await retry(1);
    expect(cardsOnScreen()).toBe('github_workspace github_run');
    await show(1, workspace('b', 'src/fix.ts'));
    expect(cardsOnScreen()).toBe('github_workspace github_run github_workspace');
    await act(async () => net.streams[1].resolve({ text: 'The tests pass now.', model: 'test/model', artifacts: [workspace('b', 'src/fix.ts'), run('run2', 'passed')], connectorData: true }));
    await flush();

    const done = await last();
    expect(done.content).toBe('The tests pass now.');
    // One card for the branch, with the files of both attempts, and the newest run.
    const shown = shownGithubCards(done.artifacts!).filter((a) => a !== null) as { type: string; data: { changes?: { path: string }[]; commit?: { sha: string }; runId?: string } }[];
    expect(shown.map((a) => a.type)).toEqual(['github_workspace', 'github_run']);
    expect(shown[0].data.changes?.map((c) => c.path)).toEqual(['src/pay.ts', 'src/fix.ts']);
    expect(shown[0].data.commit?.sha).toBe('b'.repeat(40));
    expect(shown[1].data.runId).toBe('run2');
    // Finished: a Retry of it asks the question again, and nothing else.
    expect(await retry(2)).toEqual([QUESTION]);
    expect(cardsOnScreen()).toBe('');
  });

  it('an answer without cards of its own still shows where the work is', async () => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'));
    await lose(0);
    await retry(1);
    await act(async () => net.streams[1].resolve({ text: 'It was already done.', model: 'test/model' }));
    await flush();
    expect((await last()).artifacts).toEqual([workspace('a', 'src/pay.ts')]);
  });

  it.each([
    ['dropped again', (at: number) => lose(at)],
    ['failed again', (at: number) => lose(at, new Error('It broke.'))],
    ['stopped again', (at: number) => stop(at)],
    ['no answer', (at: number) => lose(at, new ChatInterruptedError('no-answer'))]
  ])('%s before a word: the next Retry goes on from the newest point', async (_, end) => {
    for (const words of ['', 'The form is in.']) {
      cleanup();
      idb.reset();
      __resetChatStreamsForTests();
      net.streams = [];
      localStorage.clear();
      await mountAndSend();
      await show(0, workspace('a', 'src/pay.ts'));
      if (words) await say(0, words);
      await stop(0);
      const line = (sha: string) => [words, soFar(sha)].filter(Boolean).join('\n\n');

      // Nothing new came: the same place.
      await retry(1);
      await end(1);
      expect((await last()).content.includes(words)).toBe(true);
      expect(await retry(2)).toEqual(goOn(line('a')));
      // A commit came: that one.
      await show(2, workspace('b', 'src/fix.ts'));
      await end(2);
      expect(await retry(3)).toEqual(goOn(line('b')));
    }
  });

  it('a refusal before anything was sent keeps the work, and the next Retry goes on with it', async () => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'));
    await say(0, 'The form is in.');
    await stop(0);
    await retry(1);
    await lose(1, Object.assign(new Error('This chat has content from a connected account.'), { code: 'CONNECTED_DATA_NEEDS_STANDARD_MODEL' }));
    expect(await last()).toMatchObject({ notice: { kind: 'standard-model' }, artifacts: [workspace('a', 'src/pay.ts')] });
    // The refusal's words are not the model's.
    expect(await retry(2)).toEqual(goOn(soFar('a')));
    await stop(2);
    expect(await last()).toMatchObject({ content: 'The form is in.', stopped: true });
    expect(await retry(3)).toEqual(goOn(`The form is in.\n\n${soFar('a')}`));
  });

  it('a page closed while it went on leaves the cut turn as it was', async () => {
    await mountAndSend();
    await show(0, workspace('a', 'src/pay.ts'));
    await say(0, 'The form is in.');
    await stop(0);
    await retry(1);
    const saved = await last();
    expect(saved).toMatchObject({ content: 'The form is in.', stopped: true, artifacts: [workspace('a', 'src/pay.ts')] });
  });

  it('files of the message go along; its pictures stay in the message they came with', async () => {
    render(<AIChatPlatform onBack={() => {}} projects={[]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'send files' }));
    await waitFor(() => expect(net.streams).toHaveLength(1));
    expect(net.streams[0].body.attachments).toEqual([
      { name: 'look.png', mimeType: 'image/png', messageImageIndex: 0 },
      { name: 'list.csv', mimeType: 'text/csv', dataUri: files[1].dataUrl }
    ]);
    await show(0, workspace('a', 'src/pay.ts'));
    await lose(0);
    const messages = await retry(1);
    expect(messages[0].content).toEqual([{ type: 'text', text: 'Match this picture and this list' }, { type: 'image_url', image_url: { url: files[0].dataUrl } }]);
    expect(messages.at(-1)).toEqual({ role: 'user', content: CONTINUE_MESSAGE });
    expect(net.streams[1].body.attachments).toEqual([{ name: 'list.csv', mimeType: 'text/csv', dataUri: files[1].dataUrl }]);
  });

  it('any other turn that was cut off is asked again as it was', async () => {
    await mountAndSend();
    await show(0, { type: 'weather', data: {} });
    await say(0, 'High tide is ');
    await stop(0);
    expect(await retry(1)).toEqual([QUESTION]);
    expect(cardsOnScreen()).toBe('');
    // Stopped before a word: the version it set out from, as if it had not been asked for.
    await stop(1);
    expect(await last()).toMatchObject({ content: 'High tide is ' });
    expect((await last()).stopped).toBeUndefined();
  });
});
