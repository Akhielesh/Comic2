import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the transport so we can drive a stalled stream without a real server/supabase env.
const { postStreamMock, postMock } = vi.hoisted(() => ({ postStreamMock: vi.fn(), postMock: vi.fn() }));
vi.mock('./apiClient', () => {
  class ApiError extends Error {
    status: number;
    constructor(message: string, status: number) {
      super(message);
      this.status = status;
    }
  }
  return {
    postStream: (...args: unknown[]) => postStreamMock(...args),
    post: (...args: unknown[]) => postMock(...args),
    get: vi.fn(),
    ApiError
  };
});

import { sendChatMessageStream, runSwarmStream, isTransportError, StreamIdleError } from './chatApi';
import { interruptedNoticeOf } from './chatErrors';
import { resetArrivedForTests, takeArrival } from './board/arrived';
import type { LiveBoardArtifact } from '../apiTypes';

const encoder = new TextEncoder();
const sseStream = (records: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const r of records) controller.enqueue(encoder.encode(r));
      controller.close();
    }
  });

describe('sendChatMessageStream', () => {
  beforeEach(() => {
    postStreamMock.mockReset();
    postMock.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('streams deltas and resolves with the final payload (happy path)', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([
        'event: delta\ndata: {"content":"Hello "}\n\n',
        'event: delta\ndata: {"content":"world"}\n\n',
        'event: final\ndata: {"text":"Hello world","model":"m"}\n\n'
      ])
    });
    const deltas: string[] = [];
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {
      onDelta: (c) => deltas.push(c)
    });
    expect(deltas.join('')).toBe('Hello world');
    expect(res.text).toBe('Hello world');
    expect(postMock).not.toHaveBeenCalled(); // no fallback needed
  });

  it('a live board named early and again in the final answer arrives once per answer', async () => {
    resetArrivedForTests();
    const data = { key: 'desk', name: 'Desk', tiles: [{ tool: 'get_news', args: {}, density: 'compact' }] } as unknown as LiveBoardArtifact;
    const artifact = { type: 'live_board', data };
    const ask = () => {
      postStreamMock.mockResolvedValue({
        ok: true,
        body: sseStream([`event: artifact\ndata: ${JSON.stringify({ artifact })}\n\n`, `event: final\ndata: ${JSON.stringify({ text: 'Here it is.', model: 'm', artifacts: [artifact] })}\n\n`])
      });
      return sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never);
    };
    expect(takeArrival(data)).toBe(false);
    await ask();
    expect([takeArrival(data), takeArrival(data)]).toEqual([true, false]);
    // Asked for again: a new answer, so it counts again.
    await ask();
    expect([takeArrival(data), takeArrival(data)]).toEqual([true, false]);
  });

  it('falls back to the buffered endpoint when the stream stalls silently (the "loading forever" fix)', async () => {
    vi.useFakeTimers();
    // A body that never emits a byte → read() pends forever, simulating a proxy that
    // buffers/withholds the SSE stream. Previously this hung the UI indefinitely.
    const stalled = new ReadableStream<Uint8Array>({ start() {} });
    postStreamMock.mockResolvedValue({ ok: true, body: stalled });
    postMock.mockResolvedValue({ text: 'buffered answer', model: 'm' });

    const deltas: string[] = [];
    const promise = sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {
      onDelta: (c) => deltas.push(c)
    });
    // Advance past the idle watchdog window to trip the stall detector.
    await vi.advanceTimersByTimeAsync(46_000);
    const res = await promise;

    expect(postMock).toHaveBeenCalledTimes(1); // recovered via the buffered endpoint
    expect(res.text).toBe('buffered answer');
    expect(deltas).toContain('buffered answer'); // surfaced to the UI like a streamed answer
  });

  it('recovers a high-reasoning turn that streams only "thinking" and never answers (no-response fix)', async () => {
    // Exact production failure: reasoning streams, then the stream closes with NO content
    // and NO `final` event. Previously the reasoning made receivedAny=true, which SKIPPED
    // the recovery, so the turn died with "The model returned no response."
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream(['event: reasoning\ndata: {"reasoning":"let me think…"}\n\n'])
    });
    postMock.mockResolvedValue({ text: 'real answer', model: 'm' });

    const deltas: string[] = [];
    const res = await sendChatMessageStream(
      { messages: [{ role: 'user', content: 'hi' }], reasoningLevel: 'high' } as never,
      { onDelta: (c) => deltas.push(c), onReasoning: () => {} }
    );

    expect(postMock).toHaveBeenCalledTimes(1); // recovered via the buffered endpoint
    // Reasoning is downgraded on the retry so the model spends its budget answering.
    // sendChatMessage calls post('/api/chat', req, …) → the request body is arg index 1.
    const retryReq = postMock.mock.calls[0][1] as { reasoningLevel?: string };
    expect(retryReq.reasoningLevel).toBe('none');
    expect(res.text).toBe('real answer');
    expect(deltas).toContain('real answer');
  });

  it('recovers when pre-tool narration streams, a reset wipes it, and the answer ends empty (silent-blank fix)', async () => {
    // The hard case: the model streams some pre-tool narration (so content arrived), the
    // server emits `reset` to clear it before the real answer, but the real answer never
    // comes — `final` has empty text. Before the fix, the early delta left receivedContent
    // permanently true, so recovery was skipped and the turn returned a BLANK answer.
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([
        'event: delta\ndata: {"content":"Let me look that up…"}\n\n',
        'event: reset\ndata: {}\n\n',
        'event: final\ndata: {"text":"","model":"m"}\n\n'
      ])
    });
    postMock.mockResolvedValue({ text: 'the real answer', model: 'm' });

    const deltas: string[] = [];
    const resets: number[] = [];
    const res = await sendChatMessageStream(
      { messages: [{ role: 'user', content: 'hi' }] } as never,
      { onDelta: (c) => deltas.push(c), onReset: () => resets.push(1) }
    );

    expect(resets).toHaveLength(1); // the reset reached the UI (content was cleared)
    expect(postMock).toHaveBeenCalledTimes(1); // and recovery re-answered instead of returning blank
    expect(res.text).toBe('the real answer');
    expect(deltas).toContain('the real answer');
  });

  it('recovers a high-reasoning turn that TIMES OUT by retrying with light reasoning', async () => {
    // Production case: reasoning:high on the auto model exceeds the request timeout (90s).
    // Recovery must drop heavy reasoning so the buffered retry answers fast instead of
    // timing out again.
    postStreamMock.mockRejectedValue(new Error('The model took too long to respond (timed out after 90s).'));
    postMock.mockResolvedValue({ text: 'fast answer', model: 'm' });

    const res = await sendChatMessageStream(
      { messages: [{ role: 'user', content: 'hi' }], reasoningLevel: 'high' } as never,
      { onDelta: () => {} }
    );

    expect(postMock).toHaveBeenCalledTimes(1);
    const retryReq = postMock.mock.calls[0][1] as { reasoningLevel?: string };
    expect(retryReq.reasoningLevel).toBe('none');
    expect(res.text).toBe('fast answer');
  });

  it('a card-only answer (empty text, an artifact) is an answer — no re-run, no "no response"', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream(['event: final\ndata: {"text":"","model":"m","artifacts":[{"type":"chart","data":{}}]}\n\n'])
    });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'chart it' }] } as never, { onDelta: () => {} });
    expect(postMock).not.toHaveBeenCalled();
    expect(res.artifacts).toHaveLength(1);
  });

  it('a turn that timed out is retried once, not three times', async () => {
    postStreamMock.mockRejectedValue(new Error('The model took too long to respond (timed out after 55s).'));
    postMock.mockRejectedValue(Object.assign(new TypeError('Failed to fetch'), {}));
    await expect(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, { onDelta: () => {} })).rejects.toBeTruthy();
    expect(postMock).toHaveBeenCalledTimes(1);
  });
});

// code-chat-silent-rerun: the `meta` event means the server took the turn (reserved it and is
// running it). Only a turn the server never took may be re-run on the buffered endpoint; after
// `meta` nothing is re-run behind the person's back — the turn ends with a notice and Retry.
const META = 'event: meta\ndata: {"model":"m","source":"openrouter"}\n\n';
const STEP = 'event: agent_step\ndata: {"phase":"start","tool":"web_search","index":0,"iteration":1}\n\n';

/** An SSE body that sends `records`, then the connection drops (a mobile network cut). */
const droppingStream = (records: string[], error: Error = new TypeError('network error')): ReadableStream<Uint8Array> => {
  let sent = false;
  return new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true;
        for (const r of records) controller.enqueue(encoder.encode(r));
        return;
      }
      controller.error(error);
    }
  });
};

/** An SSE body that sends `records`, then goes silent forever (a proxy holding the stream). */
const stallingStream = (records: string[]): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      for (const r of records) controller.enqueue(encoder.encode(r));
    }
  });

const rejection = async (p: Promise<unknown>): Promise<unknown> => p.then(() => { throw new Error('expected a rejection'); }, (e: unknown) => e);

describe('sendChatMessageStream: re-runs only a turn the server never took', () => {
  beforeEach(() => {
    postStreamMock.mockReset();
    postMock.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('no meta: a dropped connection falls back to the buffered endpoint', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([]) });
    postMock.mockResolvedValue({ text: 'buffered answer', model: 'm' });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, { onDelta: () => {} });
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(res.text).toBe('buffered answer');
  });

  it('meta, then the connection drops during the tool phase: no buffered re-run, a connection-lost notice', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([META, STEP]) });
    postMock.mockResolvedValue({ text: 'a second, paid answer', model: 'm' });
    const steps: unknown[] = [];
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'weather?' }] } as never, { onAgentStep: (e) => steps.push(e) }));
    expect(postMock).not.toHaveBeenCalled(); // never re-run after the server took the turn
    expect(steps).toHaveLength(1);
    expect(interruptedNoticeOf(err)).toMatchObject({ kind: 'connection-lost' });
  });

  it('meta, then a partial answer, then the drop: no re-run (the partial answer stays on screen)', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([META, 'event: delta\ndata: {"content":"The tide is"}\n\n']) });
    const deltas: string[] = [];
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'tides?' }] } as never, { onDelta: (c) => deltas.push(c) }));
    expect(postMock).not.toHaveBeenCalled();
    expect(deltas.join('')).toBe('The tide is');
    expect(interruptedNoticeOf(err)?.kind).toBe('connection-lost');
  });

  it('meta, the whole final, then the drop before the stream closes: the answer is kept with all it carries', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: droppingStream([
        META,
        'event: delta\ndata: {"content":"Tides follow the moon."}\n\n',
        'event: final\ndata: {"text":"Tides follow the moon.","model":"m","citations":[{"url":"https://example.test/tides","title":"Tides"}],"images":[{"url":"https://img.example.test/moon.png","title":"Moon"}]}\n\n'
      ])
    });
    postMock.mockResolvedValue({ text: 'a second, paid answer', model: 'm' });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'tides?' }] } as never, { onDelta: () => {} });
    expect(postMock).not.toHaveBeenCalled();
    expect(res.text).toBe('Tides follow the moon.');
    expect(res.citations).toHaveLength(1);
    expect(res.images).toHaveLength(1);
  });

  it('meta, a final with only a picture, then the drop: the picture is the answer, never a paid Retry', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: droppingStream([META, STEP, 'event: final\ndata: {"text":"","model":"m","images":[{"url":"https://img.example.test/cat.png","title":"A cat"}]}\n\n'])
    });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'Draw a cat' }] } as never, { onAgentStep: () => {} });
    expect(postMock).not.toHaveBeenCalled();
    expect(res.images).toHaveLength(1);
  });

  it('meta, an empty final, then the drop: still "No answer came back", not "Connection lost"', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([META, 'event: final\ndata: {"text":"","model":"m"}\n\n']) });
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {}));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('no-answer');
  });

  it('meta, then the stream goes silent: the idle watchdog ends the turn with a notice, no re-run', async () => {
    vi.useFakeTimers();
    postStreamMock.mockResolvedValue({ ok: true, body: stallingStream([META]) });
    const promise = rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {}));
    await vi.advanceTimersByTimeAsync(46_000);
    const err = await promise;
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('connection-lost');
  });

  it('the idle watchdog’s own error is not a transport error (it cannot trigger a re-run by its words)', () => {
    expect(isTransportError(new StreamIdleError())).toBe(false);
    expect(new StreamIdleError().message).not.toMatch(/network|connection was lost|failed to fetch|load failed/i);
  });

  it('meta, then an empty final on a high-thinking turn: a no-answer notice whose Retry runs light, no re-run', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([META, 'event: reasoning\ndata: {"reasoning":"hmm…"}\n\n', 'event: final\ndata: {"text":"","model":"m"}\n\n'])
    });
    const err = await rejection(
      sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }], reasoningLevel: 'high' } as never, { onReasoning: () => {} })
    );
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)).toMatchObject({ kind: 'no-answer', lightRetry: true });
  });

  it('meta, then a final with an image and no words: the paid image is the answer, never a no-answer notice', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([
        META,
        STEP,
        'event: final\ndata: {"text":"","model":"m","images":[{"url":"https://img.example.test/cat.png","title":"A cat"}]}\n\n'
      ])
    });
    postMock.mockResolvedValue({ text: 'a second, paid answer', model: 'm' });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'Draw a cat' }] } as never, { onAgentStep: () => {} });
    expect(postMock).not.toHaveBeenCalled();
    expect(res.images).toHaveLength(1);
  });

  it('meta, then a final with a chart and no words: the chart is the answer', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([
        META,
        'event: final\ndata: {"text":"  ","model":"m","artifacts":[{"type":"agent_activity","data":{}},{"type":"chart","data":{"series":[]}}]}\n\n'
      ])
    });
    const res = await sendChatMessageStream({ messages: [{ role: 'user', content: 'Chart my steps' }] } as never, {});
    expect(postMock).not.toHaveBeenCalled();
    expect(res.artifacts?.map((a) => a.type)).toContain('chart');
  });

  it('meta, then a final that carries only the live tool trace: still "No answer came back"', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([META, 'event: final\ndata: {"text":"","model":"m","artifacts":[{"type":"agent_activity","data":{}}]}\n\n'])
    });
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {}));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('no-answer');
  });

  it('meta, then a server error (a timeout) is shown as it is: no buffered re-run', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([META, 'event: error\ndata: {"message":"This took too long (the model timed out after 90s)."}\n\n'])
    });
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, {}));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)).toBeNull();
    expect(String((err as Error).message)).toMatch(/too long/);
  });

  it('Stop is never recovered or turned into a notice', async () => {
    const ac = new AbortController();
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([META], new DOMException('aborted', 'AbortError')) });
    ac.abort();
    const err = await rejection(sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, { signal: ac.signal }));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)).toBeNull();
  });
});

describe('runSwarmStream: a billed empty swarm answer never buys a second turn', () => {
  beforeEach(() => {
    postStreamMock.mockReset();
    postMock.mockReset();
  });

  it('meta + empty final: a no-answer notice, no buffered chat turn', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: sseStream([META, 'event: final\ndata: {"text":"   ","model":"m"}\n\n']) });
    postMock.mockResolvedValue({ text: 'a second, paid answer', model: 'm' });
    const err = await rejection(runSwarmStream({ messages: [{ role: 'user', content: 'Compare three laptops' }] } as never, {}));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('no-answer');
  });

  it('meta + a synthesis with no words but cards its agents made: the cards are the answer', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([
        META,
        'event: final\ndata: {"text":"","model":"m","artifacts":[{"type":"swarm_trace","data":{}},{"type":"weather","data":{"city":"Lisbon"}}]}\n\n'
      ])
    });
    const res = await runSwarmStream({ messages: [{ role: 'user', content: 'Plan my Lisbon weekend' }] } as never, {});
    expect(postMock).not.toHaveBeenCalled();
    expect(res.artifacts?.map((a) => a.type)).toEqual(['swarm_trace', 'weather']);
  });

  it('meta + a final with only the swarm plan: a no-answer notice', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: sseStream([META, 'event: final\ndata: {"text":"","model":"m","artifacts":[{"type":"swarm_trace","data":{}}]}\n\n'])
    });
    const err = await rejection(runSwarmStream({ messages: [{ role: 'user', content: 'Compare three laptops' }] } as never, {}));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('no-answer');
  });

  it('meta, then the connection drops: a connection-lost notice, no buffered chat turn', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: droppingStream([META, 'event: trace\ndata: {"goal":"g","agents":[]}\n\n']) });
    const err = await rejection(runSwarmStream({ messages: [{ role: 'user', content: 'Compare three laptops' }] } as never, { onTrace: () => {} }));
    expect(postMock).not.toHaveBeenCalled();
    expect(interruptedNoticeOf(err)?.kind).toBe('connection-lost');
  });

  it('meta, the whole final, then the drop before the stream closes: the swarm answer is kept', async () => {
    postStreamMock.mockResolvedValue({
      ok: true,
      body: droppingStream([META, 'event: final\ndata: {"text":"Three laptops, compared.","model":"m","artifacts":[{"type":"swarm_trace","data":{}}]}\n\n'])
    });
    postMock.mockResolvedValue({ text: 'a second, paid answer', model: 'm' });
    const res = await runSwarmStream({ messages: [{ role: 'user', content: 'Compare three laptops' }] } as never, {});
    expect(postMock).not.toHaveBeenCalled();
    expect(res.text).toBe('Three laptops, compared.');
  });

  it('no meta and nothing came back (the server never took it): one regular answer, as before', async () => {
    postStreamMock.mockResolvedValue({ ok: true, body: sseStream([]) });
    postMock.mockResolvedValue({ text: 'regular answer', model: 'm' });
    const res = await runSwarmStream({ messages: [{ role: 'user', content: 'Compare three laptops' }] } as never, { onDelta: () => {} });
    expect(postMock).toHaveBeenCalledTimes(1);
    expect(res.text).toBe('regular answer');
  });
});
