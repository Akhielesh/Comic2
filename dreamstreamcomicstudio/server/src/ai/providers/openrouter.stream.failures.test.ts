// @vitest-environment node
// Every way a streamed OpenRouter turn can fail, through the real runChat and the real provider with
// a fake fetch: the cause survives, the shared-key breaker learns, and another model takes over
// exactly when it may.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runChat, type RunChatParams } from '../chat.js';
import { __resetSharedKeyCircuit, isSharedKeyCapped } from '../providerCircuit.js';
import { chatFailureCode, classifyChatError } from './errors.js';
import { spentUsageOf } from '../usage.js';
import type { ChatAttempt } from '../../../../shared/chatStream.js';

const PLANNED = 'anthropic/claude-sonnet-4.5';
const SECOND = 'google/gemini-2.5-flash';
const NET = 'openai/gpt-4o-mini';

type Body = { model: string; models?: string[]; messages: { content: unknown }[] };
type Reply = (body: Body, signal: AbortSignal) => unknown;

const fail = (status: number, message: string, headers: Record<string, string> = {}): Reply => () => ({
  ok: false,
  status,
  statusText: '',
  headers: { get: (h: string) => headers[h.toLowerCase()] ?? null },
  body: {},
  text: async () => JSON.stringify({ error: { message, code: status } })
});

/** An SSE body of `chunks`; `hang` leaves it open until the request is cancelled. */
const sse = (chunks: unknown[], opts: { hang?: boolean; comments?: boolean } = {}): Reply => (_b, signal) => ({
  ok: true,
  status: 200,
  headers: { get: () => null },
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      const enc = new TextEncoder();
      for (const c of chunks) controller.enqueue(enc.encode(`data: ${JSON.stringify(c)}\n\n`));
      if (!opts.hang) {
        controller.close();
        return;
      }
      const beat = opts.comments ? setInterval(() => controller.enqueue(enc.encode(': OPENROUTER PROCESSING\n\n')), 10) : undefined;
      signal.addEventListener('abort', () => {
        clearInterval(beat);
        controller.error(new DOMException('This operation was aborted', 'AbortError'));
      });
    }
  })
});
const text = (content: string, finish = 'stop') => ({ choices: [{ delta: { content }, finish_reason: finish }], usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.001 } });
const answers = (content = 'A full answer.'): Reply => (b, s) => sse([{ model: b.model, ...text(content) }])(b, s);

const calls: Body[] = [];
const script = (...replies: Reply[]) => {
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body: string; signal: AbortSignal }) => {
    const body = JSON.parse(init.body) as Body;
    calls.push(body);
    return (replies[calls.length - 1] ?? replies[replies.length - 1])(body, init.signal);
  }));
};

const attempts: ChatAttempt[] = [];
let shown = '';
let resets = 0;
const turn = (over: Partial<RunChatParams> = {}) =>
  runChat({
    provider: 'openrouter',
    apiKey: undefined,
    model: PLANNED,
    messages: [{ role: 'user', content: 'Explain photosynthesis briefly.' }],
    fallbackModel: NET,
    fallbackModels: [PLANNED, SECOND, NET],
    autoRouted: true,
    timeoutMs: 120,
    onDelta: (d) => {
      if (d.content) shown += d.content;
    },
    onReset: () => {
      shown = '';
      resets += 1;
    },
    onAttempt: (a) => attempts.push(a),
    ...over
  });

beforeEach(() => {
  calls.length = 0;
  attempts.length = 0;
  shown = '';
  resets = 0;
  __resetSharedKeyCircuit();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('causes another model cannot fix: one call, and the cause survives', () => {
  it.each([
    ['402 out of credit', fail(402, 'This request requires more credits, or fewer max_tokens'), 'PLATFORM_CAPPED', true],
    ['403 key limit', fail(403, 'Key limit exceeded (total limit)'), 'PLATFORM_CAPPED', true],
    ['401 bad key', fail(401, 'No auth credentials found'), 'KEY_INVALID', false],
    ['403 moderation', fail(403, 'Your input was flagged by moderation'), 'REFUSED', false],
    ['a safety stop with nothing written', sse([{ choices: [{ delta: {}, finish_reason: 'content_filter' }] }]), 'REFUSED', false]
  ])('%s', async (_name, reply, code, breakerOpen) => {
    script(reply);
    const err = await turn().catch((e) => e);
    expect(chatFailureCode(err)).toBe(code);
    expect(calls).toHaveLength(1);
    expect(isSharedKeyCapped()).toBe(breakerOpen);
    expect(attempts).toEqual([expect.objectContaining({ model: PLANNED, provider: 'openrouter', ok: false, code })]);
  });

  it('a person’s own capped key never opens the shared breaker, and points to their keys', async () => {
    const { openRouterProvider } = await import('./openrouter.js');
    script(fail(402, 'requires more credits'));
    const err = await openRouterProvider.generateTextStream!(
      { model: PLANNED, messages: [{ role: 'user', content: 'hi' }] },
      { apiKey: 'own', byok: true },
      () => undefined
    ).catch((e) => e);
    expect(isSharedKeyCapped()).toBe(false);
    expect(classifyChatError(err)).toMatchObject({ code: 'KEY_LIMIT', action: 'open_keys', retryable: false });
  });
});

describe('causes another model can fix: the next model is asked, one at a time', () => {
  it.each([
    ['503', fail(503, 'overloaded'), 'MODEL_OVERLOADED'],
    ['502', fail(502, 'bad gateway'), 'MODEL_DOWN'],
    ['529', fail(529, 'overloaded_error'), 'MODEL_OVERLOADED'],
    ['429', fail(429, 'rate limited'), 'RATE_LIMITED'],
    ['404', fail(404, 'No endpoints found'), 'MODEL_UNAVAILABLE'],
    ['an error inside a 200 stream', sse([{ error: { code: 502, message: 'Provider disconnected' }, choices: [{ finish_reason: 'error' }] }]), 'MODEL_DOWN'],
    ['silence', sse([], { hang: true }), 'MODEL_TIMEOUT']
  ])('%s', async (_name, reply, code) => {
    script(reply, answers());
    const r = await turn();
    expect(r.text).toBe('A full answer.');
    expect(shown).toBe('A full answer.');
    expect(calls.map((c) => c.model)).toEqual([PLANNED, SECOND]);
    expect(attempts.map((a) => [a.model, a.ok, a.code])).toEqual([[PLANNED, false, code], [SECOND, true, undefined]]);
    expect(attempts[1].ttftMs).toBeGreaterThanOrEqual(0);
  });

  it('a queued model that only sends keep-alive comments gives way at the first-token deadline', async () => {
    vi.stubEnv('CHAT_FIRST_TOKEN_MS', '60');
    script(sse([], { hang: true, comments: true }), answers());
    const r = await turn({ timeoutMs: 5_000 });
    expect(r.text).toBe('A full answer.');
    expect(attempts[0]).toMatchObject({ code: 'MODEL_TIMEOUT', ok: false });
    expect(attempts[0].ms).toBeLessThan(2_000);
  });

  it('thinking then silence: the thinking is discarded and the next model answers', async () => {
    script(sse([{ choices: [{ delta: { reasoning: 'Let me see. ' } }] }], { hang: true }), answers());
    const r = await turn();
    expect(r.text).toBe('A full answer.');
    expect(resets).toBe(1);
  });

  it('thinking only, then a normal end: the empty answer is recovered once', async () => {
    script(sse([{ choices: [{ delta: { reasoning: 'hmm' }, finish_reason: 'length' }] }]), answers());
    const r = await turn();
    expect(r.text).toBe('A full answer.');
    expect(calls).toHaveLength(2);
    expect(attempts[0]).toMatchObject({ ok: false, code: 'EMPTY_ANSWER' });
  });

  it('three attempts at most, and the last cause is the one reported', async () => {
    script(fail(503, 'overloaded'), fail(429, 'slow down', { 'retry-after': '20' }), fail(503, 'overloaded'), answers());
    const err = await turn().catch((e) => e);
    expect(calls.map((c) => c.model)).toEqual([PLANNED, SECOND, NET]);
    expect(classifyChatError(err, { modelName: 'GPT-4o mini' })).toMatchObject({ code: 'MODEL_OVERLOADED', message: 'GPT-4o mini is too busy right now. Try again, or use another model.' });
  });

  it('“only this model” reports the failure and asks nobody else', async () => {
    script(fail(429, 'slow down', { 'retry-after': '20' }), answers());
    const err = await turn({ onlyThisModel: true }).catch((e) => e);
    expect(calls).toHaveLength(1);
    expect(calls[0].models).toBeUndefined();
    expect(classifyChatError(err)).toMatchObject({ code: 'RATE_LIMITED', action: 'wait', retryAfterSec: 20 });
  });
});

describe('after answer text is on screen nothing starts again', () => {
  it('silence part-way: the words stay and the reply says it was cut', async () => {
    script(sse([{ model: PLANNED, choices: [{ delta: { content: 'Half an answer about' } }] }], { hang: true }), answers());
    const r = await turn();
    expect(r).toMatchObject({ text: 'Half an answer about', finishReason: 'cut' });
    expect(calls).toHaveLength(1);
    expect(r.notices?.some((n) => /stopped part-way/.test(n.message))).toBe(true);
  });

  it('an error part-way: the same, and the words that arrived are metered', async () => {
    script(sse([{ choices: [{ delta: { content: 'Half an answer about' } }] }, { error: { code: 502, message: 'gone' } }]), answers());
    const r = await turn();
    expect(r).toMatchObject({ text: 'Half an answer about', finishReason: 'cut' });
    expect(calls).toHaveLength(1);
    expect(r.usage.candidatesTokens).toBe(Math.ceil('Half an answer about'.length / 4));
  });

  it('a safety stop part-way is not passed off as a finished answer', async () => {
    script(sse([{ model: PLANNED, choices: [{ delta: { content: 'Half an answer about' } }] }, { choices: [{ delta: {}, finish_reason: 'content_filter' }] }]), answers());
    const r = await turn();
    expect(r).toMatchObject({ text: 'Half an answer about', finishReason: 'cut' });
    expect(calls).toHaveLength(1);
    expect(attempts).toEqual([expect.objectContaining({ model: PLANNED, ok: false, code: 'REFUSED' })]);
  });

  it('the length limit is reported, not passed off as a finished answer', async () => {
    script(answers('Half an ans'), answers());
    script(sse([{ model: PLANNED, ...text('Half an ans', 'length') }]));
    const r = await turn();
    expect(r).toMatchObject({ text: 'Half an ans', finishReason: 'length' });
    expect(r.notices?.some((n) => /length limit/.test(n.message))).toBe(true);
  });
});

describe('money', () => {
  it('a stream cut before its first token is metered, and a failed turn carries it', async () => {
    script(sse([], { hang: true }));
    const err = await turn({ onlyThisModel: true }).catch((e) => e);
    expect(chatFailureCode(err)).toBe('MODEL_TIMEOUT');
    expect(spentUsageOf(err)?.promptTokens).toBeGreaterThan(100);
  });

  it('a cut free model costs $0, so the paid model’s exact cost stands', async () => {
    script(sse([], { hang: true }), answers());
    const r = await turn({ model: 'acme/one:free', fallbackModels: ['acme/one:free'] });
    expect(r.usage.providerCostUsd).toBeCloseTo(0.001, 9);
  });

  it('the next model must fit what is left of the hold', async () => {
    const budget = (holdUsd: number) => ({ holdUsd, callUsd: () => 0.01 });
    script(fail(503, 'overloaded'), answers());
    expect((await turn({ budget: budget(0.01) })).text).toBe('A full answer.');
    calls.length = 0;
    script(fail(503, 'overloaded'), answers());
    await expect(turn({ budget: budget(0.005) })).rejects.toThrow(/503/);
    expect(calls).toHaveLength(1);
  });

  it('a governed turn that cannot price the next model does not switch to it', async () => {
    script(fail(503, 'overloaded'), answers());
    await expect(turn({ budget: { holdUsd: 1 } })).rejects.toThrow(/503/);
    expect(calls).toHaveLength(1);
  });

  it('connected-account content is never handed to a free model', async () => {
    const { runWithConnectorPrivacy } = await import('../privacy/scope.js');
    script(fail(503, 'overloaded'), answers());
    await runWithConnectorPrivacy(true, () => turn({ fallbackModels: [PLANNED, 'acme/one:free', NET] }));
    expect(calls.map((c) => c.model)).toEqual([PLANNED, NET]);
  });
});
