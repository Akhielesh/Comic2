import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { postStreamMock, postMock } = vi.hoisted(() => ({ postStreamMock: vi.fn(), postMock: vi.fn() }));
vi.mock('./apiClient', () => {
  class ApiError extends Error {
    status: number;
    details?: unknown;
    code?: string;
    constructor(message: string, status: number, details?: unknown) {
      super(message);
      this.status = status;
      this.details = details;
    }
  }
  return {
    postStream: (...args: unknown[]) => postStreamMock(...args),
    post: (...args: unknown[]) => postMock(...args),
    get: vi.fn(),
    ApiError
  };
});

import { ApiError } from './apiClient';
import { runSwarmStream, sendChatMessageStream } from './chatApi';
import { interruptedNoticeOf } from './chatErrors';
import { __resetResumeForTests } from './resume';
import { isServerStarting, resumeChatTurn, stopChatTurn, TurnNotKeptError, type TurnLink } from './turnStream';

const RUN = 'run-0123456789abcdef';
const encoder = new TextEncoder();
const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
/** A stream that sends these events and then ends, or is cut. */
const stream = (records: string[], cut = false) => ({
  ok: true,
  body: new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = records.shift();
      if (next) controller.enqueue(encoder.encode(next));
      else if (cut) controller.error(new TypeError('network error'));
      else controller.close();
    }
  })
});
const notKept = () => Object.assign(new ApiError('That answer is no longer kept.', 404), { code: 'TURN_NOT_KEPT' });
const starting = () => Object.assign(new ApiError('The server is starting up.', 503), { code: 'backend_starting' });
const ask = (more: Record<string, unknown> = {}) => ({ messages: [{ role: 'user', content: 'hi' }], runId: RUN, ...more }) as never;
const setOnline = (on: boolean) => Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => on });

beforeEach(() => {
  vi.useFakeTimers();
  postStreamMock.mockReset();
  postMock.mockReset();
  postMock.mockResolvedValue({ stopped: true });
  setOnline(true);
});
afterEach(() => {
  setOnline(true);
  __resetResumeForTests();
  vi.useRealTimers();
});

describe('a dropped connection joins the same answer again', () => {
  it('meta, some words, a drop: the kept turn is told again from its start, and nothing is asked twice', async () => {
    postStreamMock
      .mockResolvedValueOnce(stream([ev('meta', { model: 'm' }), ev('delta', { content: 'Half an ' })], true))
      .mockResolvedValueOnce(stream([ev('resumed', { running: true }), ev('meta', { model: 'm' }), ev('delta', { content: 'Half an answer' }), ev('final', { text: 'Half an answer, now whole.', model: 'm' })]));
    let words = '';
    const links: TurnLink[] = [];
    const answer = sendChatMessageStream(ask(), { onDelta: (c) => (words += c), onResumed: () => (words = ''), onLink: (l) => links.push(l) });
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Half an answer, now whole.');
    expect(words).toBe('Half an answer');
    expect(links).toEqual(['live', 'reconnecting', 'live']);
    expect(postStreamMock.mock.calls.map((c) => c[0])).toEqual(['/api/chat/stream', `/api/chat/turns/${RUN}/resume`]);
    expect(postStreamMock.mock.calls[0][1]).toMatchObject({ runId: RUN });
    expect(postMock).not.toHaveBeenCalled();
  });

  it('a stream that ends with no final is joined again too, and a second drop is one more look', async () => {
    postStreamMock
      .mockResolvedValueOnce(stream([ev('meta', { model: 'm' })]))
      .mockResolvedValueOnce(stream([ev('resumed', { running: true })], true))
      .mockResolvedValueOnce(stream([ev('resumed', { running: false }), ev('final', { text: 'Here.', model: 'm' })]));
    const answer = sendChatMessageStream(ask());
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Here.');
    expect(postMock).not.toHaveBeenCalled();
  });

  it('after meta, an answer the server no longer has ends as a lost connection, never a second run', async () => {
    postStreamMock.mockResolvedValueOnce(stream([ev('meta', { model: 'm' })], true)).mockRejectedValueOnce(notKept());
    const failed = sendChatMessageStream(ask()).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(interruptedNoticeOf(await failed)).toMatchObject({ kind: 'connection-lost' });
    expect(interruptedNoticeOf(await failed)).not.toHaveProperty('canPickUp');
    expect(postMock).not.toHaveBeenCalled();
  });

  it('the server cannot be reached again: the looks are few, and the card may offer another', async () => {
    postStreamMock.mockResolvedValueOnce(stream([ev('meta', { model: 'm' })], true)).mockRejectedValue(new ApiError('no answer', 0));
    const failed = sendChatMessageStream(ask()).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(interruptedNoticeOf(await failed)).toMatchObject({ kind: 'connection-lost', canPickUp: true });
    expect(postStreamMock).toHaveBeenCalledTimes(7);
  });

  it('offline it waits without asking, and the network coming back is what makes it look', async () => {
    postStreamMock.mockImplementationOnce(async () => {
      setOnline(false);
      return stream([ev('meta', { model: 'm' })], true);
    });
    const links: TurnLink[] = [];
    const answer = sendChatMessageStream(ask(), { onLink: (l) => links.push(l) });
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(postStreamMock).toHaveBeenCalledTimes(1);
    expect(links).toEqual(['live', 'offline']);
    postStreamMock.mockResolvedValueOnce(stream([ev('resumed', { running: false }), ev('final', { text: 'Kept for you.', model: 'm' })]));
    setOnline(true);
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect((await answer).text).toBe('Kept for you.');
  });

  it('before meta, a turn the server never had is asked for once in one piece, without the run id', async () => {
    postStreamMock.mockRejectedValueOnce(new ApiError('Failed to fetch', 0)).mockRejectedValueOnce(notKept());
    postMock.mockImplementation(async (path: string) => (path === '/api/chat' ? { text: 'In one piece.', model: 'm' } : { stopped: false }));
    const answer = sendChatMessageStream(ask());
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('In one piece.');
    const asked = postMock.mock.calls.filter((c) => c[0] === '/api/chat');
    expect(asked).toHaveLength(1);
    expect(asked[0][1]).not.toHaveProperty('runId');
  });

  it('sent while offline: it fails at once, and is not sent later by itself', async () => {
    setOnline(false);
    postStreamMock.mockRejectedValue(new ApiError('Failed to fetch', 0));
    const failed = await sendChatMessageStream(ask()).catch((e) => e);
    expect(failed).toBeInstanceOf(ApiError);
    expect(postStreamMock).toHaveBeenCalledTimes(1);
    expect(postMock).not.toHaveBeenCalled();
  });

  it('Stop while it is joining again ends the wait', async () => {
    const stop = new AbortController();
    postStreamMock.mockResolvedValueOnce(stream([ev('meta', { model: 'm' })], true)).mockRejectedValue(new ApiError('no answer', 0));
    const failed = sendChatMessageStream(ask(), { signal: stop.signal }).catch((e) => e);
    await vi.advanceTimersByTimeAsync(500);
    stop.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect((await failed).name).toBe('AbortError');
  });

  it('the agent team is joined again the same way, with its plan and its reset', async () => {
    postStreamMock
      .mockResolvedValueOnce(stream([ev('meta', { model: 'm' }), ev('trace', { goal: 'g', agents: [] })], true))
      .mockResolvedValueOnce(stream([ev('resumed', { running: true }), ev('trace', { goal: 'g2', agents: [] }), ev('delta', { content: 'x' }), ev('reset', {}), ev('final', { text: 'Put together.', model: 'm' })]));
    const goals: string[] = [];
    const reset = vi.fn();
    const answer = runSwarmStream(ask(), { onTrace: (t) => goals.push(t.goal), onReset: reset });
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Put together.');
    expect(goals).toEqual(['g', 'g2']);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(postMock).not.toHaveBeenCalled();
  });
});

describe('picking up an answer after a reload', () => {
  it('follows the kept answer to its end', async () => {
    postStreamMock.mockResolvedValueOnce(stream([ev('resumed', { running: true }), ev('delta', { content: 'Go' }), ev('final', { text: 'Go on.', model: 'm' })]));
    const answer = resumeChatTurn(RUN, {});
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Go on.');
  });

  it('a server that is overloaded or stumbles is asked again, and never read as "gone"', async () => {
    postStreamMock
      .mockRejectedValueOnce(new ApiError('Too many requests', 429))
      .mockRejectedValueOnce(new ApiError('Internal error', 500))
      .mockResolvedValueOnce(stream([ev('resumed', { running: false }), ev('final', { text: 'Still here.', model: 'm' })]));
    const answer = resumeChatTurn(RUN, {});
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Still here.');

    postStreamMock.mockReset().mockImplementation(async () => { throw new ApiError('Too many requests', 429); });
    const failed = resumeChatTurn(RUN, {}).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(await failed).toMatchObject({ kind: 'connection-lost', canPickUp: true });
    expect(postStreamMock.mock.calls.length).toBeLessThan(8);
  });

  it('says so when it is no longer kept, or was stopped', async () => {
    postStreamMock.mockRejectedValueOnce(notKept());
    await expect(resumeChatTurn(RUN, {})).rejects.toBeInstanceOf(TurnNotKeptError);
    postStreamMock.mockResolvedValueOnce(stream([ev('resumed', { running: false })]));
    await expect(resumeChatTurn(RUN, {})).rejects.toBeInstanceOf(TurnNotKeptError);
  });
});

describe('the server is starting', () => {
  it('the same turn is sent again by itself until the server is up', async () => {
    postStreamMock.mockRejectedValueOnce(starting()).mockRejectedValueOnce(new ApiError('Bad gateway', 502)).mockResolvedValueOnce(stream([ev('meta', {}), ev('final', { text: 'Awake.', model: 'm' })]));
    const links: TurnLink[] = [];
    const answer = sendChatMessageStream(ask({ turnId: 'turn-1' }), { onLink: (l) => links.push(l) });
    await vi.runAllTimersAsync();
    expect((await answer).text).toBe('Awake.');
    expect(links).toEqual(['starting', 'starting', 'live']);
    expect(postStreamMock.mock.calls.map((c) => (c[1] as { turnId?: string }).turnId)).toEqual(['turn-1', 'turn-1', 'turn-1']);
  });

  it('gives up after about a minute and says why', async () => {
    postStreamMock.mockImplementation(async () => { throw starting(); });
    const began = Date.now();
    const failed = sendChatMessageStream(ask()).catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await failed).code).toBe('backend_starting');
    expect(Date.now() - began).toBeLessThanOrEqual(75_000);
    expect(postMock).not.toHaveBeenCalled();
  });

  it('a missing key, a web page in place of the stream and a slow gateway are not a start', () => {
    expect(isServerStarting(starting())).toBe(true);
    expect(isServerStarting(new ApiError('', 503))).toBe(true);
    expect(isServerStarting(Object.assign(new ApiError('No key', 503), { code: 'MISSING_CHAT_API_KEY' }))).toBe(false);
    expect(isServerStarting(new ApiError('a page', 502, { url: 'x', contentType: 'text/html' }))).toBe(false);
    expect(isServerStarting(new ApiError('', 504))).toBe(false);
    expect(isServerStarting(new ApiError('', 520))).toBe(false);
  });
});

describe('an answer in one piece that comes back empty', () => {
  it('is not asked for again: it was run and counted', async () => {
    postStreamMock.mockRejectedValueOnce(new Error('Failed to fetch'));
    postMock.mockResolvedValue({ text: '', model: 'm' });
    const failed = sendChatMessageStream({ messages: [] } as never).catch((e) => e);
    await vi.runAllTimersAsync();
    expect(interruptedNoticeOf(await failed)).toMatchObject({ kind: 'no-answer' });
    expect(postMock).toHaveBeenCalledTimes(1);
  });
});

describe('stopChatTurn', () => {
  it('ends the turn on the server, and says it once more when the network is back', async () => {
    postMock.mockRejectedValueOnce(new ApiError('Failed to fetch', 0)).mockResolvedValue({ stopped: true });
    stopChatTurn(RUN);
    await vi.advanceTimersByTimeAsync(0);
    expect(postMock).toHaveBeenCalledWith(`/api/chat/turns/${RUN}/stop`, {});
    window.dispatchEvent(new Event('online'));
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(0);
    expect(postMock).toHaveBeenCalledTimes(2);
  });
});
