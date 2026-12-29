// @vitest-environment node
// How long a script may take, and what happens to one nobody waits for any more. The worker is a fake that answers
// when the test says so, and the clock is the test's own; the real runtime is covered in pyodideRunner.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

interface Fake extends EventEmitter {
  runs: { id: number; code: string }[];
  interrupt: Uint8Array;
  terminated: boolean;
}
const made = vi.hoisted(() => ({ workers: [] as unknown[] }));
vi.mock('node:worker_threads', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Worker extends Emitter {
    runs: { id: number; code: string }[] = [];
    interrupt: Uint8Array;
    terminated = false;
    constructor(_src: string, opts: { workerData: { interruptBuffer: Uint8Array } }) {
      super();
      this.interrupt = opts.workerData.interruptBuffer;
      made.workers.push(this);
    }
    postMessage(m: { type: string; id: number; code: string }) {
      if (m.type === 'run') this.runs.push({ id: m.id, code: m.code });
    }
    unref() {}
    async terminate() {
      this.terminated = true;
      return 0;
    }
  }
  return { Worker, default: { Worker } };
});

type Run = typeof import('./pyodideRunner.js').runPython;
let runPython: Run;
const workers = () => made.workers as Fake[];
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ready = async (w = workers().at(-1)!) => {
  w.emit('message', { type: 'ready' });
  await pass(0);
};
const running = (w: Fake) => w.emit('message', { type: 'running', id: w.runs.at(-1)!.id });
const finish = async (w: Fake, stdout: string) => {
  w.emit('message', { type: 'result', id: w.runs.at(-1)!.id, stdout, stderr: '', outputs: [], interrupted: false });
  await pass(0);
};
/** Follow a promise without waiting for it. */
const watch = (p: ReturnType<Run>) => {
  const seen: { result?: Awaited<ReturnType<Run>> } = {};
  void p.then((r) => (seen.result = r));
  return seen;
};

beforeEach(async () => {
  vi.useFakeTimers();
  made.workers = [];
  vi.resetModules();
  ({ runPython } = await import('./pyodideRunner.js'));
});
afterEach(() => vi.useRealTimers());

describe('a script gets the time it was given', () => {
  it('starting the runtime and fetching packages does not use up the script’s own time', async () => {
    const job = watch(runPython({ code: 'import pandas', timeoutMs: 15_000 }));
    await pass(30_000);
    await ready();
    const w = workers()[0];
    await pass(25_000);
    expect(w.interrupt[0]).toBe(0);
    running(w);
    await pass(14_000);
    expect(w.interrupt[0]).toBe(0);
    await finish(w, 'chart drawn');
    expect(job.result).toMatchObject({ ok: true, stdout: 'chart drawn' });
  });

  it('a script that runs past its time is stopped', async () => {
    const job = watch(runPython({ code: 'while True: pass', timeoutMs: 15_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await pass(15_000);
    expect(w.interrupt[0]).toBe(2);
    await pass(2_000);
    expect(job.result?.error).toMatch(/timed out/);
    expect(w.terminated).toBe(true);
  });

  it('packages that never arrive end the job with a reason', async () => {
    const job = watch(runPython({ code: 'import pandas' }));
    await pass(0);
    await ready();
    await pass(60_000);
    expect(job.result?.ok).toBe(false);
    expect(job.result?.error).toMatch(/packages/i);
    expect(workers()[0].terminated).toBe(true);
  });
});

describe('a script nobody waits for any more', () => {
  it('cancelled while it waits in line, it is never run and the next one is', async () => {
    const stop = new AbortController();
    const first = watch(runPython({ code: 'first' }));
    const second = watch(runPython({ code: 'second', signal: stop.signal }));
    const third = watch(runPython({ code: 'third' }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    stop.abort();
    await pass(0);
    expect(second.result?.ok).toBe(false);
    expect(first.result).toBeUndefined();
    await finish(w, 'one');
    expect(w.runs.map((r) => r.code)).toEqual(['first', 'third']);
    running(w);
    await finish(w, 'three');
    expect(third.result).toMatchObject({ ok: true, stdout: 'three' });
  });

  it('cancelled while the runtime starts, it is never run', async () => {
    const stop = new AbortController();
    const job = watch(runPython({ code: 'only', signal: stop.signal }));
    await pass(1_000);
    stop.abort();
    await pass(0);
    expect(job.result?.ok).toBe(false);
    await ready();
    expect(workers()[0].runs).toEqual([]);
  });

  it('cancelled while it runs, it stops and frees the line', async () => {
    const stop = new AbortController();
    const job = watch(runPython({ code: 'long', signal: stop.signal }));
    const next = watch(runPython({ code: 'next' }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await pass(1_000);
    stop.abort();
    await pass(0);
    expect(job.result?.ok).toBe(false);
    expect(w.interrupt[0]).toBe(2);
    await pass(2_000);
    await ready();
    const fresh = workers().at(-1)!;
    expect(fresh).not.toBe(w);
    expect(fresh.runs.map((r) => r.code)).toEqual(['next']);
    running(fresh);
    await finish(fresh, 'done');
    expect(next.result?.ok).toBe(true);
  });

  it('a line that does not move is said, and that script is not run later', async () => {
    void runPython({ code: 'first' });
    const second = watch(runPython({ code: 'second' }));
    await pass(61_000);
    expect(second.result).toMatchObject({ ok: false, busy: true });
    await ready();
    const w = workers()[0];
    running(w);
    await finish(w, 'one');
    expect(w.runs.map((r) => r.code)).toEqual(['first']);
  });
});
