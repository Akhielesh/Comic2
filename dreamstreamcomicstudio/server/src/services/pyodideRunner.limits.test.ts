// @vitest-environment node
// How long a script may take, and what happens to one nobody waits for any more. The Python process is a fake that answers
// when the test says so, and the clock is the test's own; the real runtime is covered in pyodideRunner.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';

interface Fake extends EventEmitter {
  runs: { id: number; code: string; kept: { path: string; bytes: Uint8Array }[] }[];
  /** The time each started script was given. The process stops it itself at that time (python/worker.ts). */
  given: number[];
  terminated: boolean;
}
const made = vi.hoisted(() => ({ workers: [] as unknown[], fetched: [] as string[][] }));
vi.mock('node:child_process', async () => {
  const { EventEmitter: Emitter } = await import('node:events');
  class Child extends Emitter {
    pid = 1;
    exitCode: number | null = null;
    signalCode: string | null = null;
    runs: { id: number; code: string; kept: unknown[] }[] = [];
    given: number[] = [];
    terminated = false;
    send(m: { type: string; id: number; code: string; kept: unknown[]; limitMs: number }) {
      if (m.type === 'run') this.runs.push({ id: m.id, code: m.code, kept: m.kept });
      if (m.type === 'go') this.given.push(m.limitMs);
      if (m.type === 'fetched') this.emit('told', m.type);
    }
    unref() {}
    kill() {
      this.terminated = true;
      this.signalCode = 'SIGKILL';
      this.emit('exit', null, 'SIGKILL');
      return true;
    }
  }
  const spawn = () => {
    const child = new Child();
    made.workers.push(child);
    return child;
  };
  return { spawn, default: { spawn } };
});
vi.mock('./python/packages.js', async (original) => ({
  ...(await original<typeof import('./python/packages.js')>()),
  fetchPackages: async (names: string[]) => void made.fetched.push(names)
}));

type Runner = typeof import('./pyodideRunner.js');
type Run = Runner['runPython'];
let runPython: Run;
let newPythonTurn: Runner['newPythonTurn'];
let endPythonTurn: Runner['endPythonTurn'];
const workers = () => made.workers as Fake[];
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const ready = async (w = workers().at(-1)!) => {
  w.emit('message', { type: 'ready' });
  await pass(0);
};
const running = (w: Fake) => w.emit('message', { type: 'running', id: w.runs.at(-1)!.id });
const say = (w: Fake, type: string, more: object = {}) => w.emit('message', { type, id: w.runs.at(-1)!.id, ...more });
const finish = async (w: Fake, stdout: string, more: object = {}) => {
  say(w, 'result', { stdout, stderr: '', outputs: [], ...more });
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
  made.fetched = [];
  vi.resetModules();
  ({ runPython, newPythonTurn, endPythonTurn } = await import('./pyodideRunner.js'));
});
afterEach(() => vi.useRealTimers());

describe('a script gets the time it was given', () => {
  it('starting the runtime and fetching packages does not use up the script’s own time', async () => {
    const job = watch(runPython({ code: 'import pandas', timeoutMs: 15_000 }));
    await pass(30_000);
    await ready();
    const w = workers()[0];
    await pass(25_000);
    expect(w.given).toEqual([]);
    running(w);
    expect(w.given).toEqual([15_000]);
    await pass(14_000);
    expect(w.terminated).toBe(false);
    await finish(w, 'chart drawn');
    expect(job.result).toMatchObject({ ok: true, stdout: 'chart drawn' });
  });

  it('a script that runs past its time is stopped', async () => {
    const job = watch(runPython({ code: 'while True: pass', timeoutMs: 15_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    expect(w.given).toEqual([15_000]);
    await pass(16_900);
    expect(w.terminated).toBe(false);
    await pass(100);
    expect(job.result?.error).toMatch(/timed out/);
    expect(w.terminated).toBe(true);
  });

  it('packages that are not on disk are fetched for it, and it is told when they are there', async () => {
    void runPython({ code: 'import scipy' });
    await pass(0);
    await ready();
    const w = workers()[0];
    const told = vi.fn();
    w.on('told', told);
    say(w, 'fetch', { names: ['scipy', 'numpy'] });
    await pass(0);
    expect(made.fetched).toEqual([['scipy', 'numpy']]);
    expect(told).toHaveBeenCalledTimes(1);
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
    const turn = newPythonTurn();
    const first = watch(runPython({ code: 'first', turn }));
    const second = watch(runPython({ code: 'second', turn, signal: stop.signal }));
    const third = watch(runPython({ code: 'third', turn }));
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
    expect(w.terminated).toBe(true);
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

describe('what a stopped script leaves', () => {
  it('a script stopped by force still shows what it had printed', async () => {
    const job = watch(runPython({ code: 'native loop', timeoutMs: 5_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    say(w, 'printed', { text: 'half way\n' });
    await pass(7_000);
    expect(job.result).toMatchObject({ ok: false, timedOut: true, limitMs: 5_000, stdout: 'half way', summary: 'Ran out of time after 5 s' });
  });

  it('a script that swallowed the stop is not reported as finished', async () => {
    const job = watch(runPython({ code: 'try: loop\nexcept: pass', timeoutMs: 5_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await pass(5_000);
    // The process says when it had to stop the script, whatever the script did about it.
    await finish(w, 'done', { timedOut: true });
    expect(job.result).toMatchObject({ ok: false, timedOut: true, limitMs: 5_000, stdout: 'done' });
  });

  it('a script that ended just before the stop arrived is not reported as stopped', async () => {
    const job = watch(runPython({ code: 'quick', timeoutMs: 5_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await pass(5_000);
    await finish(w, 'done');
    expect(job.result).toMatchObject({ ok: true, stdout: 'done' });
  });

  it('reading the files of a finished script has its own time, and the script’s limit no longer counts', async () => {
    const job = watch(runPython({ code: 'many files', timeoutMs: 5_000 }));
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await pass(4_900);
    say(w, 'ended');
    await pass(8_000);
    expect(w.terminated).toBe(false);
    await finish(w, 'saved');
    expect(job.result).toMatchObject({ ok: true, stdout: 'saved' });
  });

  it('a script that others wait behind gets the shorter limit', async () => {
    void runPython({ code: 'long', timeoutMs: 30_000 });
    void runPython({ code: 'next' });
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    expect(w.given).toEqual([15_000]);
  });

  it('a worker that dies before the script starts is replaced, and the script runs once', async () => {
    const job = watch(runPython({ code: 'only' }));
    await pass(0);
    await ready();
    workers()[0].emit('error', new Error('gone'));
    await pass(0);
    await ready();
    const fresh = workers()[1];
    expect(fresh.runs.map((r) => r.code)).toEqual(['only']);
    running(fresh);
    await finish(fresh, 'ran');
    expect(job.result).toMatchObject({ ok: true, stdout: 'ran' });
  });
});

describe('one interpreter belongs to one turn', () => {
  const file = { name: 'a.csv', path: '/output/a.csv', bytes: new Uint8Array([1, 2]) };

  it('scripts of a turn share it, and another turn gets a new one', async () => {
    const mine = newPythonTurn();
    const one = runPython({ code: 'one', turn: mine });
    await pass(0);
    await ready();
    const w = workers()[0];
    running(w);
    await finish(w, '1');
    await one;
    const two = runPython({ code: 'two', turn: mine });
    await pass(0);
    expect(w.runs.map((r) => r.code)).toEqual(['one', 'two']);
    running(w);
    await finish(w, '2');
    await two;
    void runPython({ code: 'theirs', turn: newPythonTurn() });
    await pass(0);
    await ready();
    expect(w.terminated).toBe(true);
    expect(workers()[1].runs.map((r) => r.code)).toEqual(['theirs']);
  });

  it('a turn that ends gives its interpreter up, and a new one waits for whoever is next', async () => {
    const mine = newPythonTurn();
    const one = runPython({ code: 'one', turn: mine });
    await pass(0);
    await ready();
    running(workers()[0]);
    await finish(workers()[0], '1');
    await one;
    endPythonTurn(mine);
    await pass(0);
    expect(workers()[0].terminated).toBe(true);
    expect(workers()).toHaveLength(2);
    await ready();
    void runPython({ code: 'next', turn: newPythonTurn() });
    await pass(0);
    expect(workers()).toHaveLength(2);
    expect(workers()[1].runs.map((r) => r.code)).toEqual(['next']);
  });

  it('a turn that ran nothing starts nothing when it ends', async () => {
    endPythonTurn(newPythonTurn());
    await pass(0);
    expect(workers()).toHaveLength(0);
  });

  it('files come back to a new interpreter when the first one was stopped, and the result says so', async () => {
    const mine = newPythonTurn();
    const one = runPython({ code: 'one', turn: mine });
    await pass(0);
    await ready();
    running(workers()[0]);
    await finish(workers()[0], '', { outputs: [file], all: ['/output/a.csv'] });
    await one;
    const loop = runPython({ code: 'loop', turn: mine, timeoutMs: 1_000 });
    await pass(0);
    running(workers()[0]);
    await pass(3_100);
    expect((await loop).timedOut).toBe(true);
    const after = watch(runPython({ code: 'after', turn: mine }));
    await pass(0);
    await ready();
    const fresh = workers()[1];
    expect(fresh.runs[0].kept).toEqual([{ path: '/output/a.csv', bytes: file.bytes }]);
    running(fresh);
    await finish(fresh, 'ok');
    expect(after.result).toMatchObject({ ok: true, restarted: true });
  });
});
