// DreamStream's own limit on requests ends by itself at a known time. A few seconds are waited out once, without a
// failed turn on screen; a longer wait is shown, never sat through.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { postStreamMock, postMock } = vi.hoisted(() => ({ postStreamMock: vi.fn(), postMock: vi.fn() }));
vi.mock('./apiClient', () => {
  class ApiError extends Error {
    constructor(message: string, readonly status: number) { super(message); }
  }
  return { postStream: (...a: unknown[]) => postStreamMock(...a), post: (...a: unknown[]) => postMock(...a), get: vi.fn(), ApiError };
});

import { ApiError } from './apiClient';
import { compactChatMessages, sendChatMessageStream } from './chatApi';
import { classifyChatFailure } from './chatErrors';

const limited = (retryAfterMs: number, details: Record<string, unknown> = { scope: 'text', retryAfterMs }) =>
  Object.assign(new ApiError('Many requests in a short time.', 429), { code: 'RATE_LIMITED', details, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) });
const answer = () => ({
  ok: true,
  body: new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode('event: meta\ndata: {}\n\nevent: delta\ndata: {"content":"Here."}\n\nevent: final\ndata: {"text":"Here."}\n\n'));
      c.close();
    }
  })
});
const ask = (signal?: AbortSignal) => sendChatMessageStream({ messages: [{ role: 'user', content: 'hi' }] } as never, { signal });

beforeEach(() => {
  vi.useFakeTimers();
  postStreamMock.mockReset();
  postMock.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('a request turned away by our own limit', () => {
  it('is sent again by itself when the wait is a few seconds', async () => {
    postStreamMock.mockRejectedValueOnce(limited(4_000)).mockResolvedValueOnce(answer());
    const reply = ask();
    await vi.advanceTimersByTimeAsync(3_900);
    expect(postStreamMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(400);
    expect((await reply).text).toBe('Here.');
    expect(postStreamMock).toHaveBeenCalledTimes(2);
  });

  it('is sent again once, not over and over', async () => {
    postStreamMock.mockRejectedValue(limited(4_000));
    const failed = ask().catch((e) => e);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(classifyChatFailure(await failed)).toMatchObject({ kind: 'too-fast', retryAfterSec: 4 });
    expect(postStreamMock).toHaveBeenCalledTimes(2);
  });

  it('is shown at once when the wait is long, and so is a model that is busy', async () => {
    for (const [err, kind] of [[limited(45_000), 'too-fast'], [limited(4_000, {}), 'busy']] as const) {
      postStreamMock.mockReset().mockRejectedValue(err);
      const failed = await ask().catch((e) => e);
      expect(classifyChatFailure(failed).kind).toBe(kind);
      expect(postStreamMock).toHaveBeenCalledTimes(1);
    }
  });

  it('is not sent again once the person has stopped it', async () => {
    const stop = new AbortController();
    postStreamMock.mockRejectedValue(limited(4_000));
    const failed = ask(stop.signal).catch((e) => e);
    await vi.advanceTimersByTimeAsync(1_000);
    stop.abort();
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    expect(postStreamMock).toHaveBeenCalledTimes(1);
    expect(postMock).not.toHaveBeenCalled();
  });
});

it('an answer that came back empty is not bought again', async () => {
  // The stream ended before the server had taken the turn; the plain endpoint then answers with nothing.
  postStreamMock.mockResolvedValue({ ok: true, body: new ReadableStream({ start: (c) => c.close() }) });
  postMock.mockResolvedValue({ text: '', model: 'vendor/a' });
  const failed = ask().catch((e) => e);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await failed).toMatchObject({ kind: 'no-answer' });
  expect(postMock).toHaveBeenCalledTimes(1);
});

it('a summary that never comes ends by itself, so the next one can be asked for', async () => {
  postMock.mockImplementation((_path: string, _body: unknown, opts: { signal: AbortSignal }) =>
    new Promise((_ok, no) => { opts.signal.addEventListener('abort', () => no(new DOMException('Stopped', 'AbortError'))); }));
  const ended = vi.fn();
  void compactChatMessages({ messages: [] }).catch(ended);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ended).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ended).toHaveBeenCalledTimes(1);
  postMock.mockResolvedValueOnce({ text: 'Sum', madeBy: 'model' });
  await expect(compactChatMessages({ messages: [] })).resolves.toMatchObject({ text: 'Sum' });
  expect(vi.getTimerCount()).toBe(0);
});
