// @vitest-environment node
// code-chat-stop-keeps-spending (provider half): the chat turn's stop cancels the in-flight
// OpenRouter request. A stream returns what already streamed (so the engine meters it); with nothing
// yet, and for a buffered call, it throws TurnStoppedError — never the "took too long" timeout copy.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openRouterProvider } from './openrouter.js';
import { isTurnStopped } from '../abort.js';
import type { GenerateTextRequest, ProviderContext } from './types.js';

const ctx: ProviderContext = { apiKey: 'k', byok: false };
const req = (signal: AbortSignal, over: Partial<GenerateTextRequest> = {}): GenerateTextRequest => ({
  model: 'some/model',
  messages: [{ role: 'user', content: 'hi' }],
  timeoutMs: 30_000,
  retries: 1,
  signal,
  ...over
});

/** A fetch whose SSE body sends `first`, then waits; the request's own signal errors the body. */
const streamingFetch = (first?: string) =>
  vi.fn(async (_url: string, init: { signal: AbortSignal }) => ({
    ok: true,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        if (first) controller.enqueue(new TextEncoder().encode(first));
        init.signal.addEventListener('abort', () => controller.error(new DOMException('This operation was aborted', 'AbortError')));
      }
    })
  }));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('OpenRouter follows the chat turn’s stop', () => {
  it('a stream stopped after a delta returns the partial answer', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', streamingFetch('data: {"choices":[{"delta":{"content":"Partly "}}]}\n'));
    const deltas: string[] = [];
    const out = openRouterProvider.generateTextStream!(req(stop.signal), ctx, (d) => {
      if (d.content) {
        deltas.push(d.content);
        stop.abort(); // the person taps Stop as the first words arrive
      }
    });
    const r = await out;
    expect(r.text).toBe('Partly ');
    expect(deltas).toEqual(['Partly ']);
  });

  it('a stream stopped while it was only thinking returns the streamed reasoning, so it is metered', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', streamingFetch('data: {"choices":[{"delta":{"reasoning":"Weighing the tide tables first. "}}]}\n'));
    const out = openRouterProvider.generateTextStream!(req(stop.signal), ctx, (d) => {
      if (d.reasoning) stop.abort(); // Stop pressed while the thinking trace streams, before any answer
    });
    const r = await out;
    expect(r.text).toBe('');
    expect(r.reasoning).toBe('Weighing the tide tables first. ');
  });

  it('a stream stopped before any output throws TurnStoppedError, not a timeout', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', streamingFetch());
    const out = openRouterProvider.generateTextStream!(req(stop.signal), ctx, () => undefined);
    setTimeout(() => stop.abort(), 5);
    const err = await out.catch((e: unknown) => e as Error);
    expect(isTurnStopped(err)).toBe(true);
    expect(String((err as Error).message)).not.toMatch(/stopped responding|too long|timed out/i);
  });

  it('a buffered call stopped in flight throws TurnStoppedError and is not retried', async () => {
    const stop = new AbortController();
    const fetchMock = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')));
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    const out = openRouterProvider.generateText(req(stop.signal, { retries: 3, fallbackModel: 'other/model' }), ctx);
    setTimeout(() => stop.abort(), 5);
    const err = await out.catch((e: unknown) => e as Error);
    expect(isTurnStopped(err)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
