// @vitest-environment node
// code-chat-stop-keeps-spending (provider half): the chat turn's stop cancels an OpenRouter stream in
// flight. It returns what already streamed (so the engine meters it); with nothing yet it throws
// TurnStoppedError marked cut in flight (the vendor had the prompt), never the "took too long"
// timeout copy. A buffered request already sent is NOT cancelled: the vendor finishes and bills it
// either way, so it returns with its usage for the engine to meter. A stopped turn sends nothing new.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openRouterProvider } from './openrouter.js';
import { isTurnStopped, wasCutInFlight } from '../abort.js';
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

  it('a stream stopped before any output throws TurnStoppedError marked cut in flight, not a timeout', async () => {
    const stop = new AbortController();
    vi.stubGlobal('fetch', streamingFetch());
    const out = openRouterProvider.generateTextStream!(req(stop.signal), ctx, () => undefined);
    setTimeout(() => stop.abort(), 5);
    const err = await out.catch((e: unknown) => e as Error);
    expect(isTurnStopped(err)).toBe(true);
    // The request had gone out: the engine meters its prompt side (ai/chat.ts meterCutCall).
    expect(wasCutInFlight(err)).toBe(true);
    expect(String((err as Error).message)).not.toMatch(/stopped responding|too long|timed out/i);
  });

  it('a stream on a turn already stopped is never opened (nothing sent, nothing to meter)', async () => {
    const stop = new AbortController();
    stop.abort();
    const fetchMock = streamingFetch();
    vi.stubGlobal('fetch', fetchMock);
    const err = await openRouterProvider.generateTextStream!(req(stop.signal), ctx, () => undefined).catch((e: unknown) => e as Error);
    expect(isTurnStopped(err)).toBe(true);
    expect(wasCutInFlight(err)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a buffered call already sent when the stop lands finishes and returns its usage; nothing new is sent', async () => {
    const stop = new AbortController();
    const seen: AbortSignal[] = [];
    const fetchMock = vi.fn(async (_url: string, init: { signal: AbortSignal }) => {
      seen.push(init.signal);
      stop.abort(); // Stop pressed while the vendor works on this (non-streaming) request
      await new Promise((r) => setTimeout(r, 10));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'some/model',
          choices: [{ message: { content: 'The full answer the vendor billed.' } }],
          usage: { prompt_tokens: 900, completion_tokens: 600, total_tokens: 1500, cost: 0.0042 }
        })
      };
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await openRouterProvider.generateText(req(stop.signal, { retries: 3, fallbackModel: 'other/model' }), ctx);
    // Not cancelled: the vendor bills a non-streaming request in full, so its real usage comes back.
    expect(seen[0].aborted).toBe(false);
    expect(r.usage.costUsd).toBeCloseTo(0.0042, 9);
    expect(r.usage.completionTokens).toBe(600);

    // The turn is stopped now: the next request is never sent.
    const err = await openRouterProvider.generateText(req(stop.signal), ctx).catch((e: unknown) => e as Error);
    expect(isTurnStopped(err)).toBe(true);
    expect(wasCutInFlight(err)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
