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
  const runner = await import('./pyodideRunner.js');
  runPython = (opts) => runner.runPython({ owner: 'one person', ...opts });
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

describe('whose worker it is', () => {
  const answer = async (w: Fake, stdout = 'ok', more: object = {}) => {
    w.emit('message', { type: 'running', id: w.runs.at(-1)!.id });
    w.emit('message', { type: 'result', id: w.runs.at(-1)!.id, stdout, stderr: '', outputs: [], interrupted: false, ...more });
    await pass(0);
  };

  it('the next script of the same person uses it, and one of somebody else ends it and starts its own', async () => {
    const jobs = ['a', 'a', 'b', 'a'].map((owner, i) => watch(runPython({ code: `${owner}${i}`, owner })));
    await pass(0);
    await ready();
    await answer(workers()[0]);
    await answer(workers()[0]);
    expect(workers()).toHaveLength(2);
    expect(workers()[0].terminated).toBe(true);
    await ready();
    await answer(workers()[1]);
    await ready();
    await answer(workers()[2]);
    expect(workers().map((w) => w.runs.map((r) => r.code))).toEqual([['a0', 'a1'], ['b2'], ['a3']]);
    expect(jobs.every((j) => j.result?.ok)).toBe(true);
  });

  it('a worker that has run nothing yet is for whoever comes next', async () => {
    const stop = new AbortController();
    const gone = watch(runPython({ code: 'gone', owner: 'a', signal: stop.signal }));
    const next = watch(runPython({ code: 'next', owner: 'b' }));
    await pass(0);
    stop.abort();
    await ready();
    await answer(workers()[0]);
    expect(gone.result?.ok).toBe(false);
    expect(next.result?.ok).toBe(true);
    expect(workers()).toHaveLength(1);
  });

  it('one that has grown large is ended after its script', async () => {
    const job = watch(runPython({ code: 'big' }));
    await pass(0);
    await ready();
    await answer(workers()[0], 'ok', { memoryBytes: 400 * 1024 * 1024 });
    expect(job.result?.ok).toBe(true);
    expect(workers()[0].terminated).toBe(true);
  });
});
