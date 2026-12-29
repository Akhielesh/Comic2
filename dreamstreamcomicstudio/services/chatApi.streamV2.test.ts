import { beforeEach, describe, expect, it, vi } from 'vitest';

const { postStreamMock, postMock } = vi.hoisted(() => ({ postStreamMock: vi.fn(), postMock: vi.fn() }));
vi.mock('./apiClient', () => {
  class ApiError extends Error {
    status: number;
    code?: string;
    constructor(message: string, status: number, extra?: { code?: string }) {
      super(message);
      this.status = status;
      this.code = extra?.code;
    }
  }
  return { postStream: (...a: unknown[]) => postStreamMock(...a), post: (...a: unknown[]) => postMock(...a), get: vi.fn(), ApiError };
});

import { sendChatMessageStream } from './chatApi';
import { classifyChatFailure } from './chatErrors';
import { CHAT_STREAM_HEADER } from '../shared/chatStream';

const encoder = new TextEncoder();
const stream = (...events: [string, unknown][]) => ({
  ok: true,
  body: new ReadableStream<Uint8Array>({
    start(c) {
      for (const [event, data] of events) c.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      c.close();
    }
  })
});
const ask = { messages: [{ role: 'user', content: 'hi' }] } as never;

beforeEach(() => {
  postStreamMock.mockReset();
  postMock.mockReset();
});

describe('the chat stream, version 2', () => {
  it('asks for version 2, and hands on every stage in order', async () => {
    postStreamMock.mockResolvedValue(stream(
      ['status', { phase: 'preparing' }],
      ['meta', { model: 'fixture/mid' }],
      ['status', { phase: 'asking', model: 'fixture/mid', modelName: 'Fixture Mid', expectedMs: 3000 }],
      ['something_new', { from: 'a later server' }],
      ['attempt', { model: 'fixture/mid', provider: 'openrouter', ok: true, ms: 900 }],
      ['delta', { content: 'Hello' }],
      ['answer_done', {}],
      ['final', { text: 'Hello', model: 'fixture/mid' }]
    ));
    const seen: string[] = [];
    const res = await sendChatMessageStream(ask, {
      onStatus: (e) => seen.push(e.phase),
      onMeta: () => seen.push('meta'),
      onAttempt: (a) => seen.push(`attempt ${a.model}`),
      onDelta: (t) => seen.push(t),
      onAnswerDone: () => seen.push('done')
    });
    expect(seen).toEqual(['preparing', 'meta', 'asking', 'attempt fixture/mid', 'Hello', 'done']);
    expect(res.text).toBe('Hello');
    const headers = postStreamMock.mock.calls[0][2].headers as Record<string, string>;
    expect(headers[CHAT_STREAM_HEADER]).toBe('2');
  });

  it('a refusal inside the stream is the same error a refused request gives, and is never sent again', async () => {
    postStreamMock.mockResolvedValue(stream(
      ['status', { phase: 'preparing' }],
      ['refused', { status: 402, body: { error: { message: 'Used up for today.', code: 'BUDGET_EXCEEDED' } } }]
    ));
    const err = await sendChatMessageStream(ask, {}).catch((e) => e);
    expect(err).toMatchObject({ status: 402, message: 'Used up for today.' });
    expect(classifyChatFailure(err).kind).toBe('usage-used-up');
    expect(postMock).not.toHaveBeenCalled();
  });

  it('a failure keeps its code, its model and what was tried', async () => {
    postStreamMock.mockResolvedValue(stream(
      ['meta', { model: 'fixture/large' }],
      ['error', {
        message: 'It timed out.', code: 'MODEL_TIMEOUT', retryable: true, action: 'retry', model: 'fixture/large', modelName: 'Fixture Large',
        attempts: [{ model: 'fixture/large', provider: 'openrouter', ok: false, code: 'MODEL_TIMEOUT', ms: 30000 }]
      }]
    ));
    const err = await sendChatMessageStream(ask, {}).catch((e) => e);
    expect(classifyChatFailure(err)).toMatchObject({ kind: 'timeout', modelName: 'Fixture Large', attempts: [{ model: 'fixture/large' }] });
    expect(postMock).not.toHaveBeenCalled();
  });

  it('a version 1 server still works: no status, same answer', async () => {
    postStreamMock.mockResolvedValue(stream(['meta', { model: 'm' }], ['delta', { content: 'Hi' }], ['final', { text: 'Hi', model: 'm' }]));
    const onStatus = vi.fn();
    expect((await sendChatMessageStream(ask, { onStatus })).text).toBe('Hi');
    expect(onStatus).not.toHaveBeenCalled();
  });
});
