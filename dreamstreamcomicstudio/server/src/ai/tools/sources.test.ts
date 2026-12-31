// @vitest-environment node
// Asking several sources for one thing: who is asked when, and what comes back when some do not answer.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HttpStatusError, HttpTimeoutError } from './http.js';
import { askSources, type AskOptions, type Source } from './sources.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const after = <T>(ms: number, value: T | Error, seen: string[] = [], name = '') =>
  (signal: AbortSignal): Promise<T> => {
    seen.push(name);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => (value instanceof Error ? reject(value) : resolve(value)), ms);
      signal.addEventListener('abort', () => (clearTimeout(t), seen.push(`${name} stopped`)));
    });
  };
const run = async (sources: Source<number>[], opts: Partial<AskOptions<number>> = {}, ms = 60_000) => {
  const from = Date.now();
  let took = -1;
  const done = askSources(sources, { enough: (a) => a.reduce((n, x) => n + x.value, 0) >= 3, totalMs: 12_000, eachMs: 7_000, ...opts }).then((r) => {
    took = Date.now() - from;
    return r;
  });
  await vi.advanceTimersByTimeAsync(ms);
  return { ...(await done), took };
};

it('one good answer: nobody else is asked', async () => {
  const seen: string[] = [];
  const out = await run([{ name: 'a', ask: after(200, 5, seen, 'a') }, { name: 'b', ask: after(10, 5, seen, 'b') }]);
  expect(out).toEqual({ answers: [{ source: 'a', value: 5 }], missed: [], took: 200 });
  expect(seen.filter((s) => s === 'b')).toEqual([]);
});

it('a failure, or a thin answer, asks the next one at once; the reason is kept', async () => {
  const out = await run([
    { name: 'a', ask: after<number>(100, new HttpStatusError('a returned 403', 403)) },
    { name: 'b', ask: after(100, 1) },
    { name: 'c', ask: after(100, 2) }
  ]);
  expect(out.answers.map((a) => a.source)).toEqual(['b', 'c']);
  expect(out.missed).toEqual([{ source: 'a', why: 'refused', reason: 'it refused the request (403)' }]);
  expect(out.took).toBe(300);
});

it('one that hangs gets company after a moment, and is stopped once it is not needed', async () => {
  const seen: string[] = [];
  const out = await run([{ name: 'a', ask: after(60_000, 5, seen, 'a') }, { name: 'b', ask: after(200, 5, seen, 'b') }], { hedgeMs: 2_000 });
  expect(out).toMatchObject({ answers: [{ source: 'b', value: 5 }], missed: [], took: 2_200 });
  expect(seen).toContain('a stopped');
});

it('with something in hand it waits only a little for more', async () => {
  const out = await run([{ name: 'a', ask: after(100, 1) }, { name: 'b', ask: after(60_000, 5) }], { extraMs: 1_500 });
  expect(out.took).toBe(1_600);
  expect(out.answers).toEqual([{ source: 'a', value: 1 }]);
  expect(out.missed).toEqual([{ source: 'b', why: 'timeout', reason: 'no answer in time' }]);
});

it('ends in time when all hang, and each is told how long it has', async () => {
  const told: number[] = [];
  const hang = (name: string, timeoutMs?: number): Source<number> => ({ name, timeoutMs, ask: (_s, ms) => (told.push(ms), new Promise((_, no) => setTimeout(() => no(new HttpTimeoutError('x timed out')), ms))) });
  const out = await run([hang('a'), hang('b', 1_000), hang('c')], { totalMs: 9_000 });
  expect(out.took).toBeLessThanOrEqual(9_000);
  expect(told[0]).toBe(7_000);
  expect(told[1]).toBe(1_000);
  expect(told[2]).toBe(4_500);
  expect(out.missed.map((m) => m.why)).toEqual(['timeout', 'timeout', 'timeout']);
});

it("a person's stop ends it at once", async () => {
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 300);
  const out = await run([{ name: 'a', ask: after(5_000, 5) }], { signal: stop.signal });
  expect(out).toEqual({ answers: [], missed: [{ source: 'a', why: 'cancelled', reason: 'stopped' }], took: 300 });
});
