// useStudio — the live message queue, "Up next" (agent-editor plan §3 A1; lead decisions D1, D2).
// A fake server whose streams stay open until the test closes them, so a director turn can be "running".

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { StreamRequest, StudioEvent } from '../../shared/comic/events';
import type { Card } from '../../shared/comic/doc';
import { DEFAULT_CAPS, type StudioCaps } from '../../shared/comic/capabilities';
import { makeSampleDoc } from './conversation/testing/fixtures';
import { QUEUE_PREFIX, QUEUE_STORAGE_PREFIX } from './messageQueue';
import { COMPOSE_EVENT, keepRefusedInComposer, type ComposeRequest } from './conversation/composerBus';

const api = vi.hoisted(() => ({
  loadStudioProject: vi.fn(),
  streamStudio: vi.fn(),
  signStudioUrls: vi.fn(),
  cancelStudio: vi.fn(),
  steerStudio: vi.fn()
}));

vi.mock('./studioApi', async (importOriginal) => {
  const real = await importOriginal<typeof import('./studioApi')>();
  return { ...real, ...api };
});

import { StudioApiError } from './studioApi';
import { BUSY_REFUSED_COPY, OFFLINE_GOES_FIRST_COPY, STEER_GOES_NEXT_COPY, queueHoldInputOf, useStudio, type UseStudioDeps } from './useStudio';
import { initialStudioState, type PendingUserMessage, type StudioState } from './studioReducer';
import { holdReason } from './messageQueue';
import { STEER_LIMITS } from '../../shared/comic/events';
import { __resetOnlineStore } from '../ds/useOnline';

interface FakeStream {
  req: StreamRequest;
  emit: (e: StudioEvent) => void;
  resolve: () => void;
}

let streams: FakeStream[] = [];
let rev = 5;
let msgSeq = 0;

const QUEUE_ON: StudioCaps = { ...DEFAULT_CAPS, liveAgent: { queue: true, steer: false, conflicts: false } };
const STEER_ON: StudioCaps = { ...DEFAULT_CAPS, liveAgent: { queue: true, steer: true, conflicts: false } };

const setup = async (caps: StudioCaps | null = QUEUE_ON, deps: UseStudioDeps = {}) => {
  api.loadStudioProject.mockResolvedValue({ doc: makeSampleDoc(), urls: {}, ...(caps ? { caps } : {}) });
  const hook = renderHook(({ id }) => useStudio(id, deps), { initialProps: { id: 'proj_1' } });
  await waitFor(() => expect(hook.result.current.doc).not.toBeNull());
  return hook;
};

const messages = () => streams.filter((s) => s.req.kind === 'message');
const lastStream = () => streams[streams.length - 1];
const textOf = (s: FakeStream) => (s.req.kind === 'message' ? s.req.text : undefined);
const emit = (s: FakeStream, e: StudioEvent) => act(() => s.emit(e));
const close = async (s: FakeStream) => {
  emit(s, { type: 'done', rev, spentUsd: 0 });
  await act(async () => s.resolve());
};
/** The server records the user's message, then the director's reply lands (the stream may stay open for renders). */
const reply = (s: FakeStream, text = 'Done.', cards?: Card[]) => {
  rev += 1;
  emit(s, { type: 'ops', rev, ops: [{ op: 'message', msg: { id: `u_${(msgSeq += 1)}`, role: 'user', text: textOf(s) || '', at: rev } }] });
  rev += 1;
  emit(s, { type: 'ops', rev, ops: [{ op: 'message', msg: { id: `a_${(msgSeq += 1)}`, role: 'assistant', text, at: rev, ...(cards ? { cards } : {}) } }] });
};
/** The server refuses in-stream with BUSY (another tab or device holds the turn), then closes. */
const busy = async (s: FakeStream) => {
  emit(s, { type: 'error', code: 'BUSY', message: "I'm still working on your last message — wait for it to finish, or press stop." });
  await act(async () => s.resolve());
};
/** The server refuses in-stream before it records the message (not BUSY: a cooldown, a refusal), then closes. */
const fail = async (s: FakeStream, code = 'COOLDOWN') => {
  emit(s, { type: 'error', code, message: 'Give it a few seconds, then try again.' });
  await act(async () => s.resolve());
};
const OPTIONS_CARD: Card = { type: 'options', id: 'card_mood', question: 'Which mood?', choices: [{ id: 'm1', label: 'Moody' }] };

beforeEach(() => {
  streams = [];
  rev = 5;
  msgSeq = 0;
  window.sessionStorage.clear();
  api.loadStudioProject.mockReset();
  api.signStudioUrls.mockReset().mockResolvedValue({});
  api.cancelStudio.mockReset().mockResolvedValue(undefined);
  api.steerStudio.mockReset().mockResolvedValue({ ok: true, msgId: 'msg_steer' });
  api.streamStudio.mockReset().mockImplementation(
    (_id: string, req: StreamRequest, onEvent: (e: StudioEvent) => void, signal?: AbortSignal) =>
      new Promise<void>((resolve, reject) => {
        streams.push({ req, emit: onEvent, resolve });
        signal?.addEventListener('abort', () => reject(new StudioApiError('aborted', 'Cancelled.')));
      })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('send() while the director works', () => {
  it("returns 'queued' and the queue holds the note — nothing is dropped and no second turn starts", async () => {
    const { result } = await setup();
    let first: unknown;
    await act(async () => {
      first = await result.current.send('draw the rooftop');
    });
    expect(first).toBe('sent');
    expect(result.current.turnLocked).toBe(true);

    let second: unknown;
    await act(async () => {
      second = await result.current.send('  and make it rain  ');
    });
    expect(second).toBe('queued');
    expect(result.current.queue?.map((n) => n.text)).toEqual(['and make it rain']);
    expect(messages()).toHaveLength(1);
  });

  it("with the queue off it is 'refused' (no queue, no second request) and a notice says why the words wait", async () => {
    const { result } = await setup(null);
    act(() => void result.current.send('draw the rooftop'));
    expect(result.current.notice ?? null).toBeNull();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('and make it rain');
    });
    expect(outcome).toBe('refused');
    expect(result.current.queue).toBeUndefined();
    expect(result.current.sendNow).toBeUndefined();
    expect(messages()).toHaveLength(1);
    // Before, a board or inspector send moved to the message box with no word why.
    expect(result.current.notice).toMatchObject({
      kind: 'info',
      text: 'The director is still working on your last message, so this one is waiting in the message box. Send it when it finishes.'
    });
    expect(result.current.notice?.text).toBe(BUSY_REFUSED_COPY);
  });

  it('a board send refused while busy (queue off) lands in the message box with that notice: keepRefusedInComposer', async () => {
    const { result } = await setup(null);
    act(() => void result.current.send('draw the rooftop'));
    const composed: ComposeRequest[] = [];
    const onCompose = (e: Event) => composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, onCompose);
    try {
      await act(async () => {
        await keepRefusedInComposer(result.current.send('Write page 2'), 'Write page 2');
      });
    } finally {
      window.removeEventListener(COMPOSE_EVENT, onCompose);
    }
    expect(composed).toEqual([{ text: 'Write page 2', append: true }]);
    expect(result.current.notice?.text).toBe(BUSY_REFUSED_COPY);
    expect(messages()).toHaveLength(1);
  });

  it('notes that cannot wait (inline files, a card answer, a full queue) are refused with visible words', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('', [{ name: 'script.txt', mimeType: 'text/plain', dataUrl: 'data:text/plain;base64,SGk=' }]);
    });
    expect(outcome).toBe('refused');
    expect(result.current.notice?.text).toMatch(/can’t wait in Up next/);
    for (let i = 0; i < 10; i += 1) await act(async () => void (await result.current.send(`note ${i}`)));
    await act(async () => {
      outcome = await result.current.send('the eleventh');
    });
    expect(outcome).toBe('refused');
    expect(result.current.notice?.text).toMatch(/Up next is full \(10 notes\)/);
    expect(result.current.queue).toHaveLength(10);
  });
});

describe('the drain (D1)', () => {
  it('when the reply lands, exactly one request goes out with the combined text', async () => {
    const { result } = await setup();
    act(() => void result.current.send('draw the rooftop'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    await act(async () => void (await result.current.send('add a cat')));
    expect(messages()).toHaveLength(1);

    reply(s1, 'Drawing the rooftop.');
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(lastStream().req).toEqual({ kind: 'message', text: `${QUEUE_PREFIX}\n1. make it rain\n2. add a cat` });
    expect(result.current.queue).toEqual([]);
    // The first stream still carries its renders; still one drained request, not one per note.
    await close(s1);
    expect(messages()).toHaveLength(2);
  });

  it('notes about different pages drain as separate turns, in order, each with its own focus', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('darker sky', { focus: { pageId: 'pg_2' } })));
    await act(async () => void (await result.current.send('bigger title', { focus: { pageId: 'pg_1' } })));
    reply(s1);
    await waitFor(() => expect(messages()).toHaveLength(2));
    const s2 = lastStream();
    expect(s2.req).toEqual({ kind: 'message', text: `${QUEUE_PREFIX} darker sky`, focus: { pageId: 'pg_2' } });
    expect(result.current.queue?.map((n) => n.text)).toEqual(['bigger title']);
    reply(s2);
    await waitFor(() => expect(messages()).toHaveLength(3));
    expect(lastStream().req).toEqual({ kind: 'message', text: `${QUEUE_PREFIX} bigger title`, focus: { pageId: 'pg_1' } });
  });

  it('BUSY on a drained note puts it back at the head of Up next — never a failed bubble — and "Try again" re-sends it', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    reply(s1);
    await waitFor(() => expect(messages()).toHaveLength(2));
    // Meanwhile another note is queued behind the drained one.
    await act(async () => void (await result.current.send('add a cat')));

    await busy(lastStream());
    expect(result.current.pendingMessage).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain', 'add a cat']);
    expect(result.current.queueHold).toBe('elsewhere');
    expect(messages()).toHaveLength(2);

    act(() => result.current.releaseQueue?.());
    await waitFor(() => expect(messages()).toHaveLength(3));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX}\n1. make it rain\n2. add a cat`);
  });

  it('after BUSY it retries on its own a few times, spaced out, then waits for a tap', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    vi.useFakeTimers();
    reply(s1);
    await act(async () => undefined);
    expect(messages()).toHaveLength(2);
    for (const [i, wait] of [8_000, 20_000, 45_000].entries()) {
      await busy(lastStream());
      expect(result.current.queueRetriesLeft).toBe(true);
      await act(async () => void vi.advanceTimersByTime(wait - 1));
      expect(messages()).toHaveLength(2 + i);
      await act(async () => void vi.advanceTimersByTime(1));
      expect(messages()).toHaveLength(3 + i);
    }
    await busy(lastStream());
    expect(result.current.queueRetriesLeft).toBe(false);
    await act(async () => void vi.advanceTimersByTime(120_000));
    expect(messages()).toHaveLength(5);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain']);
  });

  it('a message sent straight from the composer that meets BUSY (another tab) waits in Up next instead of failing', async () => {
    const { result } = await setup();
    act(() => void result.current.send('hello from this tab'));
    await busy(lastStream());
    expect(result.current.pendingMessage).toBeNull();
    expect(result.current.queue?.map((n) => n.text)).toEqual(['hello from this tab']);
    expect(result.current.queueHold).toBe('elsewhere');
  });
});

describe('a message that did not go (never replaced by the drain)', () => {
  it('a failure before the server took it (COOLDOWN) holds Up next: the typed words stay on the failed bubble', async () => {
    const { result } = await setup();
    act(() => void result.current.send('draw the rooftop'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    await fail(s1);
    expect(result.current.pendingMessage).toMatchObject({ text: 'draw the rooftop', status: 'failed', code: 'COOLDOWN' });
    expect(messages()).toHaveLength(1);
    expect(result.current.queueHold).toBe('failed');
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain']);

    // "Try again" re-sends the failed message first; the note goes after its reply.
    act(() => result.current.retryPendingMessage());
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(lastStream().req).toEqual({ kind: 'message', text: 'draw the rooftop' });
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain']);
    reply(lastStream());
    await waitFor(() => expect(messages()).toHaveLength(3));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
  });

  it('a failed first batch holds the next batch (a different focus); Dismiss lets it go', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('darker sky', { focus: { pageId: 'pg_2' } })));
    await act(async () => void (await result.current.send('bigger title', { focus: { pageId: 'pg_1' } })));
    reply(s1);
    await waitFor(() => expect(messages()).toHaveLength(2));
    await fail(lastStream());
    expect(result.current.pendingMessage).toMatchObject({ text: `${QUEUE_PREFIX} darker sky`, status: 'failed' });
    expect(messages()).toHaveLength(2);
    expect(result.current.queueHold).toBe('failed');
    expect(result.current.queue?.map((n) => n.text)).toEqual(['bigger title']);

    act(() => result.current.dismissPendingMessage());
    await waitFor(() => expect(messages()).toHaveLength(3));
    expect(lastStream().req).toEqual({ kind: 'message', text: `${QUEUE_PREFIX} bigger title`, focus: { pageId: 'pg_1' } });
  });

  it('"Send anyway" past a failed message sends the notes and puts the failed words back in the message box', async () => {
    const composed: ComposeRequest[] = [];
    const onCompose = (e: Event) => composed.push((e as CustomEvent<ComposeRequest>).detail);
    window.addEventListener(COMPOSE_EVENT, onCompose);
    try {
      const { result } = await setup();
      act(() => void result.current.send('draw the rooftop'));
      const s1 = lastStream();
      await act(async () => void (await result.current.send('make it rain')));
      await fail(s1, 'FORBIDDEN');
      act(() => result.current.releaseQueue?.());
      await waitFor(() => expect(messages()).toHaveLength(2));
      expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
      expect(composed).toEqual([{ text: 'draw the rooftop', append: true, focus: false }]);
      expect(result.current.notice?.text).toMatch(/didn’t go is back in the message box/);
    } finally {
      window.removeEventListener(COMPOSE_EVENT, onCompose);
    }
  });
});

describe('holds', () => {
  it('holds while the last reply has an unanswered options card; "Send anyway" sends it', async () => {
    const { result } = await setup();
    act(() => void result.current.send('make a cover'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('and a back cover')));
    reply(s1, 'Which mood?', [{ type: 'options', id: 'card_mood', question: 'Which mood?', choices: [{ id: 'm1', label: 'Moody' }] }]);
    await close(s1);
    expect(messages()).toHaveLength(1);
    expect(result.current.queueHold).toBe('question');
    expect(result.current.queue).toHaveLength(1);

    act(() => result.current.releaseQueue?.());
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} and a back cover`);
  });

  it('holds while a spend gate is open', async () => {
    const { result } = await setup();
    act(() => void result.current.send('draw it'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('then a cat')));
    rev += 1;
    const gate = { id: 'g1', action: { type: 'render_cover' as const }, title: 'Draw the cover', summary: '', estimateUsd: 0.07, imageCount: 1, model: 'm', createdAt: 1, status: 'open' as const, reason: 'policy' as const };
    emit(s1, { type: 'ops', rev, ops: [{ op: 'gate', gate }] });
    reply(s1, 'Approve the cover?');
    await close(s1);
    expect(result.current.queueHold).toBe('gate');
    expect(messages()).toHaveLength(1);
  });

  it('Stop holds the notes ("Stopped. 1 note is waiting") until the creator sends them', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    await act(async () => result.current.cancel());
    expect(api.cancelStudio).toHaveBeenCalled();
    reply(s1, 'Stopped.');
    await close(s1);
    expect(result.current.queueHold).toBe('stopped');
    expect(messages()).toHaveLength(1);

    act(() => result.current.releaseQueue?.());
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(result.current.queue).toEqual([]);
  });

  it('a Stop pressed with nothing waiting does not hold notes from a later run (plan_pages)', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => result.current.cancel());
    await close(s1);
    act(() => void result.current.act({ type: 'plan_pages' } as never));
    const plan = lastStream();
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('use six pages');
    });
    expect(outcome).toBe('queued');
    expect(result.current.queueHold).toBe('plan_pages');
    await close(plan);
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} use six pages`);
    expect(result.current.queueHold).toBeNull();
  });

  it('an options-card answer on a free turn goes out even while BUSY elsewhere holds Up next', async () => {
    const { result } = await setup();
    act(() => void result.current.send('make a cover'));
    const s1 = lastStream();
    reply(s1, 'Which mood?', [OPTIONS_CARD]);
    await close(s1);
    // A note sent from here meets BUSY (another tab holds the turn) and waits in Up next.
    act(() => void result.current.send('and a back cover'));
    await busy(lastStream());
    expect(result.current.queueHold).toBe('elsewhere');
    expect(result.current.turnLocked).toBe(false);

    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('Moody', { card: { id: 'card_mood', choiceIds: ['m1'] } });
    });
    expect(outcome).toBe('sent');
    expect(messages()).toHaveLength(3);
    expect(lastStream().req).toEqual({ kind: 'message', text: 'Moody', card: { id: 'card_mood', choiceIds: ['m1'] } });
    expect(result.current.queue?.map((n) => n.text)).toEqual(['and a back cover']);
  });

  it('plan_pages holds the turn lock: a message queues instead of meeting BUSY, and goes once the plan is in', async () => {
    const { result } = await setup();
    act(() => void result.current.act({ type: 'plan_pages' } as never));
    const plan = lastStream();
    expect(result.current.turnLocked).toBe(true);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('use six pages');
    });
    expect(outcome).toBe('queued');
    expect(result.current.queueHold).toBe('plan_pages');
    expect(messages()).toHaveLength(0);
    await close(plan);
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} use six pages`);
  });

  it('a reload brings saved notes back held — never sent on their own — and "Send" sends them', async () => {
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'proj_1', JSON.stringify({ v: 1, notes: [{ id: 'n1', text: 'make it rain', at: 1 }, { id: 'n2', text: 'add a cat', at: 2 }] }));
    const { result } = await setup();
    await waitFor(() => expect(result.current.queue).toHaveLength(2));
    expect(result.current.queueHold).toBe('restored');
    expect(messages()).toHaveLength(0);
    act(() => result.current.releaseQueue?.());
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX}\n1. make it rain\n2. add a cat`);
  });

  it('the queue is saved per project in sessionStorage as it changes', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('make it rain')));
    const saved = JSON.parse(window.sessionStorage.getItem(QUEUE_STORAGE_PREFIX + 'proj_1') || '{}');
    expect(saved.notes.map((n: { text: string }) => n.text)).toEqual(['make it rain']);
    act(() => result.current.clearQueue?.());
    expect(window.sessionStorage.getItem(QUEUE_STORAGE_PREFIX + 'proj_1')).toBeNull();
  });
});

describe('the hold input every queue site reads (SETTLE-UI #3)', () => {
  // The send path, the Up next line and the drain all build holdReason's input with queueHoldInputOf, so this tab's
  // message on its way is never left out at one of them: a 'sending' one passes the question it follows.
  const asked = (): StudioState => {
    const doc = makeSampleDoc();
    doc.conversation = [
      { id: 'u0', role: 'user', text: 'make a cover', at: 1 },
      { id: 'a0', role: 'assistant', text: 'Which mood?', at: 2, cards: [OPTIONS_CARD] }
    ];
    return { ...initialStudioState(), base: doc, doc, queue: { notes: [{ id: 'n1', text: 'and a back cover', at: 3 }], held: null, express: null, force: false, busyRetries: 0 } } as StudioState;
  };
  const answer = (status: PendingUserMessage['status']): PendingUserMessage => ({ id: 'p1', text: 'Moody', attachments: [], at: 4, status, card: { id: 'card_mood', choiceIds: ['m1'] }, streamId: 's2' });

  it('an open question holds Up next until the answer is on its way; a sending answer passes it, a failed one holds as failed', () => {
    expect(holdReason(queueHoldInputOf(asked()))).toBe('question');
    const sending = { ...asked(), pendingMessage: answer('sending') };
    expect(queueHoldInputOf(sending).pending).toBe(sending.pendingMessage);
    expect(holdReason(queueHoldInputOf(sending))).toBeNull();
    expect(holdReason(queueHoldInputOf({ ...asked(), pendingMessage: answer('failed') }))).toBe('failed');
  });

  it('useStudio has no other way into holdReason: the send path, the Up next line and the drain all pass queueHoldInputOf', () => {
    const src = readFileSync(resolve(process.cwd(), 'components/comicstudio/useStudio.ts'), 'utf8');
    const calls = [...src.matchAll(/holdReason\(([^)]{0,40})/g)].map((m) => m[1]);
    expect(calls.length).toBe(3);
    for (const arg of calls) expect(arg.startsWith('queueHoldInputOf(')).toBe(true);
  });

  it('reads the event hold and a running plan_pages from the state as well', () => {
    expect(holdReason(queueHoldInputOf({ ...asked(), queue: { ...asked().queue!, held: 'stopped' } }))).toBe('stopped');
    const planning = { ...asked(), streams: { a1: { id: 'a1', kind: 'action', actionType: 'plan_pages', startedAt: 1 } } } as unknown as StudioState;
    expect(holdReason(queueHoldInputOf(planning))).toBe('plan_pages');
  });
});

describe('editing the queue', () => {
  it('edit, move and remove change Up next', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    for (const t of ['one', 'two', 'three']) await act(async () => void (await result.current.send(t)));
    const [a, b, c] = result.current.queue!.map((n) => n.id);
    act(() => result.current.editQueued?.(b, 'two, louder'));
    act(() => result.current.moveQueued?.(c, -1));
    expect(result.current.queue?.map((n) => n.text)).toEqual(['one', 'three', 'two, louder']);
    act(() => result.current.moveQueuedTo?.(a, 2));
    act(() => result.current.removeQueued?.(c));
    expect(result.current.queue?.map((n) => n.text)).toEqual(['two, louder', 'one']);
  });
});

describe('Send now', () => {
  it('steering off (D2): Stop the director, then send that note alone', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('first')));
    await act(async () => void (await result.current.send('second')));
    const second = result.current.queue![1].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(second);
    });
    expect(outcome).toBe('queued');
    expect(api.cancelStudio).toHaveBeenCalledTimes(1);
    expect(result.current.queueSendingNow).toBe(second);
    // This Stop is "Send now"'s: it does not hold the rest of Up next.
    expect(result.current.queueHold).toBeNull();
    expect(result.current.queue?.[0].text).toBe('second');
    // The stopped turn ends: that one note goes, alone; the other keeps waiting for the next turn.
    reply(s1, 'Stopped.');
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} second`);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['first']);
    expect(result.current.queueHold).toBeNull();
  });

  it('steering on: the note joins the running turn through the steer call and leaves Up next', async () => {
    const steerStudio = vi.fn(async () => ({ ok: true as const, msgId: 'msg_steer' }));
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('make it rain', { focus: { pageId: 'pg_2' } })));
    const id = result.current.queue![0].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(id);
    });
    expect(outcome).toBe('sent');
    expect(steerStudio).toHaveBeenCalledWith('proj_1', { text: 'make it rain', focus: { pageId: 'pg_2' } });
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.queue).toEqual([]);
  });

  it('the live controller steers through studioApi.steerStudio (no injected steer call needed)', async () => {
    const { result } = await setup(STEER_ON);
    expect(result.current.queueSteers).toBe(true);
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('make it rain')));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(result.current.queue![0].id);
    });
    expect(outcome).toBe('sent');
    expect(api.steerStudio).toHaveBeenCalledWith('proj_1', { text: 'make it rain' });
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.queue).toEqual([]);
  });

  it('steering off: the default steer call is never used (D2 stays)', async () => {
    const { result } = await setup(QUEUE_ON);
    expect(result.current.queueSteers).toBe(false);
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('make it rain')));
    await act(async () => void (await result.current.sendNow!(result.current.queue![0].id)));
    expect(api.steerStudio).not.toHaveBeenCalled();
    expect(api.cancelStudio).toHaveBeenCalledTimes(1);
  });

  it('steering on but the turn already ended (NOT_RUNNING): the note stays and goes next', async () => {
    const steerStudio = vi.fn(async () => {
      throw new StudioApiError('conflict', 'Nothing is running.', { status: 409, code: 'NOT_RUNNING' });
    });
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(result.current.queue![0].id);
    });
    expect(outcome).toBe('queued');
    expect(result.current.queue).toHaveLength(1);
    expect(result.current.error).toBeNull();
    reply(s1, 'Done.', [{ type: 'options', id: 'q', question: 'More?', choices: [{ id: 'y', label: 'Yes' }] }]);
    // "Send now" goes even past the new reply's question.
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
  });

  describe('a steer call still open when the turn ends (the server may already have the note)', () => {
    /** A steer call that answers only when the test says so. */
    const openSteer = () => {
      const answer: { ok?: (v: { ok: true; msgId: string }) => void; refuse?: (e: unknown) => void } = {};
      const steerStudio = vi.fn(
        () =>
          new Promise<{ ok: true; msgId: string }>((resolve, reject) => {
            answer.ok = resolve;
            answer.refuse = reject;
          })
      );
      return { steerStudio, answer };
    };
    const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    /** "go" runs, "make it rain" waits in Up next and Send now steers it; then the turn ends before the answer. */
    const steerThenTurnEnds = async (steerStudio: NonNullable<UseStudioDeps['steerStudio']>) => {
      const hook = await setup(STEER_ON, { steerStudio });
      const { result } = hook;
      act(() => void result.current.send('go'));
      const s1 = lastStream();
      await act(async () => void (await result.current.send('make it rain')));
      const id = result.current.queue![0].id;
      let pending!: Promise<unknown>;
      act(() => {
        pending = result.current.sendNow!(id);
      });
      expect(steerStudio).toHaveBeenCalledTimes(1);
      reply(s1, 'Done.');
      await settle();
      expect(result.current.messageBusy).toBe(false);
      // The drain left the note out: it is neither sent again nor gone while its steer call is open.
      expect(messages().map(textOf)).toEqual(['go']);
      expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain']);
      return { ...hook, pending };
    };

    it('the server took it (200): the note is committed once, as the steered message, never also as a new turn', async () => {
      const { steerStudio, answer } = openSteer();
      const { result, pending } = await steerThenTurnEnds(steerStudio);
      let outcome: unknown;
      await act(async () => {
        answer.ok!({ ok: true, msgId: 'msg_steer' });
        outcome = await pending;
      });
      expect(outcome).toBe('sent');
      expect(result.current.queue).toEqual([]);
      await settle();
      expect(messages().map(textOf)).toEqual(['go']);
    });

    it('NOT_RUNNING after the turn ended: the note goes exactly once, as the next message', async () => {
      const { steerStudio, answer } = openSteer();
      const { result, pending } = await steerThenTurnEnds(steerStudio);
      let outcome: unknown;
      await act(async () => {
        answer.refuse!(new StudioApiError('conflict', 'Nothing is running.', { status: 409, code: 'NOT_RUNNING' }));
        outcome = await pending;
      });
      expect(outcome).toBe('queued');
      await waitFor(() => expect(messages()).toHaveLength(2));
      expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
      reply(lastStream(), 'Raining.');
      await settle();
      expect(messages().map(textOf)).toEqual(['go', `${QUEUE_PREFIX} make it rain`]);
      expect(result.current.queue).toEqual([]);
    });

    it('COOLDOWN after the turn ended: the note does not sit in Up next — it drains once the answer is in', async () => {
      const { steerStudio, answer } = openSteer();
      const { result, pending } = await steerThenTurnEnds(steerStudio);
      let outcome: unknown;
      await act(async () => {
        answer.refuse!(new StudioApiError('cooldown', 'Give it a few seconds, then try again.', { status: 429, code: 'COOLDOWN' }));
        outcome = await pending;
      });
      expect(outcome).toBe('refused');
      await waitFor(() => expect(messages()).toHaveLength(2));
      expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
      await settle();
      expect(messages()).toHaveLength(2);
      expect(result.current.queue).toEqual([]);
    });
  });

  it('Send now on one restored note sends only that note: the rest stay held after its reply (never auto-sent)', async () => {
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'proj_1', JSON.stringify({ v: 1, notes: [{ id: 'n1', text: 'make it rain', at: 1 }, { id: 'n2', text: 'add a cat', at: 2 }] }));
    const { result } = await setup();
    await waitFor(() => expect(result.current.queue).toHaveLength(2));
    await act(async () => void (await result.current.sendNow!('n1')));
    expect(messages()).toHaveLength(1);
    reply(lastStream());
    await close(lastStream());
    expect(messages()).toHaveLength(1);
    expect(result.current.queueHold).toBe('restored');
    expect(result.current.queue?.map((n) => n.id)).toEqual(['n2']);
  });

  it('a steer that fails for another reason (NOT_AVAILABLE) falls back to Stop-then-send, with calm words and no error', async () => {
    const steerStudio = vi.fn(async () => {
      throw new StudioApiError('not_available', 'Steering is not available.', { status: 404, code: 'NOT_AVAILABLE' });
    });
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('first')));
    await act(async () => void (await result.current.send('make it rain')));
    const id = result.current.queue![1].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(id);
    });
    expect(outcome).toBe('queued');
    expect(steerStudio).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBeNull();
    expect(result.current.notice?.text).toBe('Couldn’t add it to this step, so the director stops and it goes next.');
    expect(api.cancelStudio).toHaveBeenCalledTimes(1);
    expect(result.current.queueSendingNow).toBe(id);
    expect(result.current.queueHold).toBeNull();
    reply(s1, 'Stopped.');
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['first']);
  });

  for (const code of ['BUSY', 'LIMIT'] as const) {
    it(`a steer refused with ${code} goes first when the turn ends — the director is not stopped`, async () => {
      const message = code === 'BUSY' ? 'The director already has 3 notes in hand.' : 'That note is long.';
      const kind = code === 'BUSY' ? 'conflict' : 'limit';
      const steerStudio = vi.fn(async () => {
        throw new StudioApiError(kind, message, { status: 409, code });
      });
      const { result } = await setup(STEER_ON, { steerStudio });
      act(() => void result.current.send('go'));
      const s1 = lastStream();
      await act(async () => void (await result.current.send('first')));
      await act(async () => void (await result.current.send('make it rain')));
      const id = result.current.queue![1].id;
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current.sendNow!(id);
      });
      expect(outcome).toBe('queued');
      expect(api.cancelStudio).not.toHaveBeenCalled();
      expect(result.current.error).toBeNull();
      expect(result.current.notice?.text).toBe(message);
      expect(result.current.queueSendingNow).toBe(id);
      // The director finishes on its own; that note then goes first, alone.
      reply(s1, 'Done.');
      await waitFor(() => expect(messages()).toHaveLength(2));
      expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} make it rain`);
      expect(result.current.queue?.map((n) => n.text)).toEqual(['first']);
    });
  }

  it('a steer refused with COOLDOWN says why and keeps the note where it is (nothing stops, nothing jumps the line)', async () => {
    const steerStudio = vi.fn(async () => {
      throw new StudioApiError('cooldown', 'Give it a few seconds, then try again.', { status: 429, code: 'COOLDOWN' });
    });
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('first')));
    await act(async () => void (await result.current.send('make it rain')));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(result.current.queue![1].id);
    });
    expect(outcome).toBe('refused');
    expect(result.current.error).toBe('Give it a few seconds, then try again.');
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.queueSendingNow).toBeNull();
    expect(result.current.queue?.map((n) => n.text)).toEqual(['first', 'make it rain']);
  });

  it(`a note over STEER_LIMITS.noteChars (${STEER_LIMITS.noteChars}) never tries to steer: it goes first when the turn ends`, async () => {
    const steerStudio = vi.fn(async () => ({ ok: true as const, msgId: 'msg_steer' }));
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('x'.repeat(STEER_LIMITS.noteChars + 1))));
    const id = result.current.queue![0].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(id);
    });
    expect(outcome).toBe('queued');
    expect(steerStudio).not.toHaveBeenCalled();
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.notice?.text).toBe(STEER_GOES_NEXT_COPY.LIMIT);
    expect(result.current.queueSendingNow).toBe(id);
  });

  it('a steer refused for its content (CONTENT_POLICY) says why and keeps the note', async () => {
    const steerStudio = vi.fn(async () => {
      throw new StudioApiError('content_policy', 'That note can’t be used.', { status: 422, code: 'CONTENT_POLICY' });
    });
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    await act(async () => void (await result.current.send('make it rain')));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(result.current.queue![0].id);
    });
    expect(outcome).toBe('refused');
    expect(result.current.error).toBe('That note can’t be used.');
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.queue).toHaveLength(1);
  });

  // A4 (wave 2) verified the steer path against its refusal table; these two cases were not covered yet.
  it('steering on, a note with photos: a steer carries text only, so the director stops and the note goes next (D2)', async () => {
    const { result } = await setup(STEER_ON);
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('add this cat', { inboxPaths: ['u/x/inbox/cat.webp'] })));
    const id = result.current.queue![0].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(id);
    });
    expect(outcome).toBe('queued');
    expect(api.steerStudio).not.toHaveBeenCalled();
    expect(api.cancelStudio).toHaveBeenCalledTimes(1);
    expect(result.current.queueSendingNow).toBe(id);
    reply(s1, 'Stopped.');
    await waitFor(() => expect(messages()).toHaveLength(2));
    const sent = lastStream().req;
    expect(sent.kind === 'message' && sent.attachments).toEqual([{ inboxPath: 'u/x/inbox/cat.webp' }]);
  });

  it('steering on during a plan_pages run: Send now neither steers nor stops it — the note goes the moment the plan is in', async () => {
    const { result } = await setup(STEER_ON);
    act(() => void result.current.act({ type: 'plan_pages' } as never));
    const plan = lastStream();
    await act(async () => void (await result.current.send('use six pages')));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(result.current.queue![0].id);
    });
    expect(outcome).toBe('queued');
    expect(api.steerStudio).not.toHaveBeenCalled();
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(messages()).toHaveLength(0);
    await close(plan);
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} use six pages`);
  });

  it('when only a hold keeps the queue (the turn is free), Send now sends at once', async () => {
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'proj_1', JSON.stringify({ v: 1, notes: [{ id: 'n1', text: 'make it rain', at: 1 }] }));
    const { result } = await setup();
    await waitFor(() => expect(result.current.queue).toHaveLength(1));
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!('n1');
    });
    expect(outcome).toBe('sent');
    expect(messages()).toHaveLength(1);
    expect(api.cancelStudio).not.toHaveBeenCalled();
  });
});

describe('offline (ag-queue): Up next waits for the network instead of draining into a failure', () => {
  const setOnline = (online: boolean) =>
    act(() => {
      Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
      window.dispatchEvent(new Event(online ? 'online' : 'offline'));
    });
  afterEach(() => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
    __resetOnlineStore();
  });

  it('nothing drains while offline, a note typed meanwhile joins Up next, and back online they go once, in order', async () => {
    const { result } = await setup();
    act(() => void result.current.send('draw the rooftop'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    setOnline(false);
    reply(s1, 'Drawing the rooftop.');
    await close(s1);
    // The turn is free, but the device is offline: the note waits and says why.
    expect(messages()).toHaveLength(1);
    expect(result.current.queueHold).toBe('offline');
    // A message typed now waits behind it instead of failing (the box clears: it was queued).
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('add a cat');
    });
    expect(outcome).toBe('queued');
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain', 'add a cat']);
    expect(messages()).toHaveLength(1);
    // Back online: one combined message, nothing on a timer.
    setOnline(true);
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(lastStream().req).toEqual({ kind: 'message', text: `${QUEUE_PREFIX}\n1. make it rain\n2. add a cat` });
    expect(result.current.queue).toEqual([]);
  });

  it('an options-card answer offline is not queued (it goes and its failure says so), as before', async () => {
    const { result } = await setup();
    setOnline(false);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('Moody', { card: { id: 'card_mood', choiceIds: ['m1'] } });
    });
    expect(outcome).toBe('sent');
    expect(result.current.queue).toEqual([]);
  });

  it('Send now offline neither steers nor stops the Director: the note goes first once the device is back', async () => {
    const steerStudio = vi.fn(async () => ({ ok: true as const, msgId: 'msg_steer' }));
    const { result } = await setup(STEER_ON, { steerStudio });
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('one')));
    await act(async () => void (await result.current.send('two')));
    setOnline(false);
    const two = result.current.queue![1].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(two);
    });
    expect(outcome).toBe('queued');
    expect(steerStudio).not.toHaveBeenCalled();
    expect(api.cancelStudio).not.toHaveBeenCalled();
    expect(result.current.queue?.map((n) => n.text)).toEqual(['two', 'one']);
    expect(result.current.queueSendingNow).toBe(two);
    expect(result.current.notice?.text).toBe(OFFLINE_GOES_FIRST_COPY);
    reply(s1, 'Done.');
    await close(s1);
    expect(messages()).toHaveLength(1);
    setOnline(true);
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} two`);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['one']);
  });

  // Review (ag-queue): Send now offline cleared the Stop / reload hold, so once back online the drain sent the other
  // held notes with no tap. Online, Send now on a free turn sends that one note and the hold stays on the rest.
  it('after Stop, Send now offline sends only that note once back online: the others keep waiting for a tap', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    for (const t of ['one', 'two', 'three']) await act(async () => void (await result.current.send(t)));
    await act(async () => result.current.cancel());
    reply(s1, 'Stopped.');
    await close(s1);
    expect(result.current.queueHold).toBe('stopped');
    setOnline(false);
    expect(result.current.queueOffline).toBe(true);
    const one = result.current.queue![0].id;
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.sendNow!(one);
    });
    expect(outcome).toBe('queued');
    expect(messages()).toHaveLength(1);
    setOnline(true);
    expect(result.current.queueOffline).toBe(false);
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} one`);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['two', 'three']);
    expect(result.current.queueHold).toBe('stopped');
    // That turn ends: the rest still wait for the person.
    const s2 = lastStream();
    reply(s2, 'On it.');
    await close(s2);
    await act(async () => undefined);
    expect(messages()).toHaveLength(2);
    expect(result.current.queueHold).toBe('stopped');
  });

  it('notes restored after a reload are never sent by a Send now made offline, beyond the one pressed', async () => {
    window.sessionStorage.setItem(QUEUE_STORAGE_PREFIX + 'proj_1', JSON.stringify({ v: 1, notes: [{ id: 'r1', text: 'one', at: 1 }, { id: 'r2', text: 'two', at: 2 }] }));
    const { result } = await setup();
    await waitFor(() => expect(result.current.queue).toHaveLength(2));
    expect(result.current.queueHold).toBe('restored');
    setOnline(false);
    await act(async () => void (await result.current.sendNow!('r2')));
    expect(messages()).toHaveLength(0);
    setOnline(true);
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} two`);
    expect(result.current.queue?.map((n) => n.text)).toEqual(['one']);
    expect(result.current.queueHold).toBe('restored');
  });

  // Review (ag-queue): a message typed offline on a free turn joined Up next and drained as "(Sent while you were
  // working:) …" although nothing was running. It goes by itself, exactly as typed, as it would have online.
  it('a message typed offline on a free turn waits, then goes exactly as typed (no queue prefix), by itself', async () => {
    const { result } = await setup();
    setOnline(false);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('draw the rooftop');
    });
    expect(outcome).toBe('queued');
    expect(result.current.queue?.[0]).toMatchObject({ text: 'draw the rooftop', asTyped: true });
    // A second message typed meanwhile would have waited behind the first online too: it is an ordinary note.
    await act(async () => void (await result.current.send('and make it rain')));
    expect(result.current.queue?.[1].asTyped).toBeUndefined();
    setOnline(true);
    await waitFor(() => expect(messages()).toHaveLength(1));
    expect(lastStream().req).toEqual({ kind: 'message', text: 'draw the rooftop' });
    const s1 = lastStream();
    reply(s1, 'Drawing it.');
    await close(s1);
    await waitFor(() => expect(messages()).toHaveLength(2));
    expect(textOf(lastStream())).toBe(`${QUEUE_PREFIX} and make it rain`);
  });

  // Review (ag-queue): a note keeps only words, photos and focus, so "Try again" on a stopped reply (resume) and the
  // Simple start's first message (start) lost what made them what they were. Offline they go as before: the failure
  // bubble's Try again keeps every option.
  it('offline, a message that continues a stopped reply or opens a Simple start is not turned into a note', async () => {
    const { result } = await setup();
    setOnline(false);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.send('Try again', { resume: true });
    });
    expect(outcome).toBe('sent');
    expect(result.current.queue).toEqual([]);
    expect(lastStream().req).toMatchObject({ kind: 'message', text: 'Try again', resume: true });
    await close(lastStream());
    await act(async () => {
      outcome = await result.current.send('A dragon who is scared of the dark', { start: 'simple' });
    });
    expect(outcome).toBe('sent');
    expect(result.current.queue).toEqual([]);
    expect(lastStream().req).toMatchObject({ kind: 'message', text: 'A dragon who is scared of the dark', hint: { start: 'simple' } });
  });

  it('the hold input carries the device being offline to every queue site', () => {
    const s = { ...initialStudioState(), queue: { notes: [{ id: 'n1', text: 'x', at: 1 }], held: null, express: null, force: false, busyRetries: 0 } } as StudioState;
    expect(holdReason(queueHoldInputOf(s))).toBeNull();
    expect(holdReason(queueHoldInputOf(s, true))).toBe('offline');
  });
});

describe('Undo of a removed note (ag-queue)', () => {
  it('puts the note back where it was', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    for (const t of ['one', 'two', 'three']) await act(async () => void (await result.current.send(t)));
    const two = result.current.queue![1];
    act(() => result.current.removeQueued!(two.id));
    expect(result.current.queue?.map((n) => n.text)).toEqual(['one', 'three']);
    act(() => result.current.restoreQueued!(two, 1, null));
    expect(result.current.queue?.map((n) => n.text)).toEqual(['one', 'two', 'three']);
    // Twice is once.
    act(() => result.current.restoreQueued!(two, 1, null));
    expect(result.current.queue).toHaveLength(3);
  });

  it('after Stop, Undo of the last waiting note keeps the hold: it never sends what the person held', async () => {
    const { result } = await setup();
    act(() => void result.current.send('go'));
    const s1 = lastStream();
    await act(async () => void (await result.current.send('make it rain')));
    await act(async () => result.current.cancel());
    reply(s1, 'Stopped.');
    await close(s1);
    expect(result.current.queueHold).toBe('stopped');
    const note = result.current.queue![0];
    act(() => result.current.removeQueued!(note.id));
    expect(result.current.queue).toEqual([]);
    act(() => result.current.restoreQueued!(note, 0, 'stopped'));
    expect(result.current.queue?.map((n) => n.text)).toEqual(['make it rain']);
    expect(result.current.queueHold).toBe('stopped');
    await act(async () => undefined);
    expect(messages()).toHaveLength(1);
  });
});
