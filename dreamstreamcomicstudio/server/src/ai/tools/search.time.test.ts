// @vitest-environment node
// A web search whose first sources hang still reaches the next ones, and ends by itself before the chat turn stops
// waiting for it. Every request is a fake and the clock is the test's own.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { webSearch } from './search.js';
import { toolDeadlineMs } from './toolDeadline.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
    new Promise<never>((_, reject) => {
      const fail = () => reject(new DOMException('aborted', 'AbortError'));
      if (init?.signal?.aborted) fail();
      init?.signal?.addEventListener('abort', fail);
    }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('every source hangs: more than one was tried, and the search ends in time', async () => {
  const from = Date.now();
  let done: { ms: number; tried: string[] } | undefined;
  void webSearch('tide tables lisbon').then((r) => (done = { ms: Date.now() - from, tried: r.tried }));
  for (let i = 0; i < 120 && !done; i += 1) await vi.advanceTimersByTimeAsync(250);
  expect(done?.tried.length).toBeGreaterThan(1);
  expect(done!.ms).toBeLessThan(toolDeadlineMs('web_search')!);
});
