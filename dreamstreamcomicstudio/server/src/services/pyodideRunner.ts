// Sandboxed Python execution via Pyodide (CPython compiled to WASM), run in a process of its own (python/process.ts).
//
// The AI authors Python; THIS module runs it deterministically. Three properties matter:
//
//   1. ISOLATION. The process has none of the server's settings, may read only Pyodide's files and our wheels, may write
//      and start nothing and has no network. Python's `import js` sees a curated set of harmless built-ins. An
//      interpreter belongs to one turn at a time (PythonTurn): the scripts of one answer share it like the cells of a
//      notebook, and the next turn gets a new one. Nothing else could give a clean start: files, imported modules and
//      settings all outlive a script.
//
//   2. LIVENESS. Pyodide runs Python synchronously, in a process that is not the server's. It stops a script itself when
//      its time is up (KeyboardInterrupt); one that is still stuck past a hard deadline (a native loop) is ended from
//      here, and so is one nobody waits for any more.
//
//   3. NOTHING VANISHES. What a script printed and saved comes back even when it failed or ran out of time, and a file
//      over a limit is named with its size.
//
// COST: one interpreter at a time, with a memory limit (PYTHON_MEMORY_MB): a script that needs more gets a MemoryError and
// the server never notices. Packages load per run, when a script needs them (python/worker.ts); we deliberately do NOT
// preload numpy/Pillow/pandas: WASM memory never shrinks once allocated, so preloading would pin ~500MB in the
// container. A turn that ends gives its interpreter up (endPythonTurn), which returns that memory, and a plain new one is
// started for whoever is next.

import type { ChildProcess } from 'node:child_process';
import type { MadeFileLook } from '../../../apiTypes.js';
import { HARNESS_PY } from './python/harness.js';
import { fetchPackages, INSTEAD_OF, pyodidePath, WITHHELD_IMPORTS, WITHHELD_PACKAGES, wheelsForWorker } from './python/packages.js';
import { startPythonProcess } from './python/process.js';

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 30_000;
/** The least a script gets, however long the wait before it was. */
const MIN_TIMEOUT_MS = 3_000;
// Grace between the interrupt the process raises itself (KeyboardInterrupt) and ending the process.
const HARD_KILL_GRACE_MS = 2_000;
/** Reading the finished script's files, and looking inside them. */
const WRAP_UP_MS = 12_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024; // 20MB total cap across all produced files
const MAX_OUTPUT_FILES = 40;
/** What one turn's files may take on the host while the turn lasts. */
const MAX_KEPT_BYTES = 20 * 1024 * 1024;
const INIT_TIMEOUT_MS = 90_000; // first load pulls CPython/WASM; be generous
// Each part of a job has its own limit, so a slow start or download never eats the script's time.
const QUEUE_TIMEOUT_MS = 60_000; // waiting behind other people's scripts
const PACKAGES_TIMEOUT_MS = 45_000; // fetching and importing what the script imports

export interface RunPythonFile {
  name: string;
  bytes: Uint8Array;
}

export interface RunPythonOutput {
  /** Relative to /output, folders included: "charts/sales.png". */
  name: string;
  mimeType: string;
  bytes: Uint8Array;
  /** The same for the same bytes. */
  hash?: string;
  /** What a look inside the file found (python/harness.ts `look`). */
  look?: MadeFileLook;
}

export interface RunPythonResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** The files this run made or changed, also when it failed. */
  outputs: RunPythonOutput[];
  /** The failure as the script's author would see it: its own lines only, no runtime internals. */
  error?: string;
  /** The failure on one line: "KeyError: 'Close' (line 2)". */
  summary?: string;
  /** The Python exception's name, when that is what ended the run. */
  errorType?: string;
  /** The script was never started: others were still running when its wait ran out. */
  busy?: true;
  /** It used up its time. What it printed and saved before that is here. */
  timedOut?: true;
  /** The time it had, in ms (with `timedOut`). */
  limitMs?: number;
  /** A module that is not there: 'download' may work a second time, 'absent' never will; `instead` names what does the job. */
  missing?: { name: string; why: 'download' | 'absent'; instead?: string };
  /** The bare last value, as a notebook shows it, when there is one. */
  value?: string;
  /** Files that were over a limit and stayed behind. */
  left?: { name: string; bytes: number; reason: 'large' | 'many' }[];
  /** An earlier script of this turn ran in an interpreter that is gone: its files were put back, its variables were not. */
  restarted?: true;
  /** Everything now in /output and /work. */
  files?: string[];
}

// Refused before anything starts, with what to use instead (python/packages.ts says why).
const WITHHELD_IMPORT = new RegExp(`(?:^|\\n)\\s*(?:import|from)\\s+(${WITHHELD_IMPORTS.join('|')})\\b`);

const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  geojson: 'application/geo+json',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
  xml: 'application/xml',
  yaml: 'text/yaml',
  yml: 'text/yaml',
  ics: 'text/calendar',
  py: 'text/x-python',
  sql: 'application/sql',
  pdf: 'application/pdf',
  zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.ms-excel.sheet.macroEnabled.12',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};

export const mimeForName = (name: string): string => {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return EXT_MIME[ext] || 'application/octet-stream';
};

/**
 * One answer's use of Python. Its scripts share an interpreter, so variables and files are there for the next script;
 * no other turn ever sees them. Made by whoever builds the turn's tools and given back with endPythonTurn.
 */
export interface PythonTurn {
  /** Copies of the files its scripts left, put back if the interpreter had to be replaced. */
  kept: Map<string, Uint8Array>;
  /** Scripts run so far. */
  runs: number;
  /** Set once the turn is over: nothing is kept for it any more. */
  over?: true;
}

export const newPythonTurn = (): PythonTurn => ({ kept: new Map(), runs: 0 });

interface RunMessage {
  type: 'run';
  id: number;
  code: string;
  files: RunPythonFile[];
  kept: { path: string; bytes: Uint8Array }[];
}

interface ResultMessage {
  type: 'result';
  id: number;
  stdout: string;
  stderr: string;
  error?: string;
  detail?: { type: string; summary: string };
  missing?: { name: string; why: 'download' | 'absent' };
  value?: string;
  outputs: { name: string; path?: string; bytes: Uint8Array; hash?: string; look?: MadeFileLook }[];
  kept?: { path: string; bytes: Uint8Array }[];
  left?: { name: string; bytes: number; reason: 'large' | 'many' }[];
  all?: string[];
  /** The interpreter is gone, or in a state nobody should inherit. */
  spent?: true;
  /** It was gone before the script started, so running it again on a new one repeats nothing. */
  neverStarted?: true;
  timedOut?: true;
}

type WorkerMessage =
  | ResultMessage
  /** Packages that are not on disk yet. The process has no network, so they are fetched here; it waits for `fetched`. */
  | { type: 'fetch'; id: number; names: string[] }
  /** The packages are in. The script itself starts at the answer, `go`, which says how long it has. */
  | { type: 'running'; id: number }
  /** Text printed so far, sent on as it comes. */
  | { type: 'printed'; id: number; text: string }
  /** The script is over; its files are being read. */
  | { type: 'ended'; id: number };

interface Job {
  settle: (msg: ResultMessage) => void;
  running: () => void;
  ended: () => void;
  started: boolean;
  printed: string;
}

interface WorkerHandle {
  worker: ChildProcess;
  ready: Promise<void>;
  jobs: Map<number, Job>;
  /** The turn whose variables and files are in this interpreter; unset while it is still new. */
  turn?: PythonTurn;
  /** Set when the process is gone or spoiled (a failed start, an interrupted run) → replaced. */
  dead: boolean;
}

let handle: WorkerHandle | null = null;
let seq = 0;

const resultOf = (id: number, error: string, more: Partial<ResultMessage> = {}): ResultMessage =>
  ({ type: 'result', id, stdout: '', stderr: '', error, outputs: [], ...more });

/** A message to a process that has just ended is not an error of its own: its exit is what counts. */
const tell = (h: WorkerHandle, message: object): void => {
  try { h.worker.send(message, () => undefined); } catch { /* its exit follows */ }
};

function spawnWorker(): WorkerHandle {
  const h: WorkerHandle = { worker: startPythonProcess(), ready: Promise.resolve(), jobs: new Map(), dead: false };
  const { worker } = h;

  h.ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Python runtime failed to start in time.')), INIT_TIMEOUT_MS);
    timer.unref?.();
    const over = (error?: string) => {
      clearTimeout(timer);
      reject(new Error(error || 'Python runtime failed to start.'));
    };
    worker.once('message', (m: { type: string; error?: string }) => {
      if (m?.type !== 'ready') return over(m?.error);
      clearTimeout(timer);
      resolve();
    });
    worker.once('error', () => over());
    worker.once('exit', () => over());
  });
  // An interpreter started ahead of time has nobody waiting on it yet; the next caller sees the failure and starts another.
  h.ready.catch(() => { h.dead = true; });

  worker.on('message', (m: WorkerMessage) => {
    const job = h.jobs.get(m?.id);
    if (!job) return;
    if (m.type === 'result') job.settle(m);
    else if (m.type === 'running') job.running();
    else if (m.type === 'printed') job.printed += m.text;
    else if (m.type === 'ended') job.ended();
    else if (m.type === 'fetch') void fetchPackages(Array.isArray(m.names) ? m.names : []).then(() => tell(h, { type: 'fetched', id: m.id }));
  });
  const fail = () => {
    h.dead = true;
    for (const [id, job] of h.jobs) {
      job.settle(resultOf(id, 'The Python runtime stopped unexpectedly.', { stdout: job.printed, spent: true, ...(job.started ? {} : { neverStarted: true as const }) }));
    }
  };
  worker.on('error', fail);
  worker.on('exit', fail);

  tell(h, {
    type: 'start',
    pyodidePath: pyodidePath(),
    harness: HARNESS_PY,
    wheels: wheelsForWorker(),
    withheld: WITHHELD_PACKAGES,
    limits: { bytes: MAX_OUTPUT_BYTES, files: MAX_OUTPUT_FILES, looks: 12, printed: 16_000, stream: 16_000, named: 8 }
  });
  return h;
}

/** The interpreter this turn may use: the one it already has, a new one nobody used, or a fresh start. */
async function workerFor(turn: PythonTurn): Promise<WorkerHandle> {
  if (handle && !handle.dead && (!handle.turn || handle.turn === turn)) {
    try {
      await handle.ready;
      if (!handle.dead) {
        handle.turn = turn;
        return handle;
      }
    } catch {
      // init failed — fall through to respawn
    }
  }
  await dropWorker();
  const h = (handle = spawnWorker());
  h.turn = turn;
  await h.ready;
  return h;
}

async function dropWorker(h = handle): Promise<void> {
  if (!h) return;
  h.dead = true;
  if (handle === h) handle = null;
  const { worker } = h;
  if (!worker.pid || worker.exitCode !== null || worker.signalCode !== null) return;
  // The next one starts when this one's memory is back.
  await new Promise<void>((resolve) => {
    worker.once('exit', () => resolve());
    if (!worker.kill('SIGKILL')) resolve();
  });
}

/**
 * The turn is over: forget its files, and give its interpreter up so its memory comes back. A plain new one is started
 * at once, while nobody waits for it, for whoever runs Python next. Safe to call twice, and for a turn that ran nothing.
 */
export function endPythonTurn(turn: PythonTurn): void {
  turn.over = true;
  turn.kept.clear();
  if (handle?.turn !== turn || !turn.runs) return;
  const h = handle;
  const next = queue.then(async () => {
    if (handle !== h) return;
    await dropWorker(h);
    if (!waiting && !handle) handle = spawnWorker();
  });
  queue = next.then(() => undefined, () => undefined);
}

// Serialize runs: one worker, one interpreter. Two concurrent runs would corrupt each other, so each call chains onto
// the previous one.
let queue: Promise<unknown> = Promise.resolve();
/** Scripts in line behind the one that runs. */
let waiting = 0;

const keepFiles = (turn: PythonTurn, result: ResultMessage): void => {
  if (turn.over) return;
  // A file its script deleted is not put back later.
  if (result.all) for (const path of [...turn.kept.keys()]) if (!result.all.includes(path)) turn.kept.delete(path);
  let total = [...turn.kept.values()].reduce((n, b) => n + b.length, 0);
  for (const f of [...result.outputs, ...(result.kept ?? [])]) {
    if (!f.path) continue;
    const before = turn.kept.get(f.path)?.length ?? 0;
    if (total - before + f.bytes.length > MAX_KEPT_BYTES) continue;
    total += f.bytes.length - before;
    turn.kept.set(f.path, f.bytes);
  }
};

/**
 * Run AI-authored Python in the sandbox. Input files land in `/input/<name>`; files the code writes to `/output/` (where
 * it starts, so a plain "report.csv" counts) are returned as bytes with an inferred MIME type and a look inside.
 *
 * `turn` shares variables and files between the scripts of one answer; without one, the script runs on its own and leaves
 * nothing behind. `timeoutMs` is the script's own time, at most: others in line, or a `budgetMs` for the whole job that the
 * wait and the downloads have used up, make it shorter. Once `signal` aborts nobody waits for the result: a script still
 * in line is never started, and a running one is interrupted so the next can go.
 */
export async function runPython(opts: {
  code: string;
  files?: RunPythonFile[];
  timeoutMs?: number;
  budgetMs?: number;
  turn?: PythonTurn;
  signal?: AbortSignal;
}): Promise<RunPythonResult> {
  const { signal } = opts;
  const turn = opts.turn ?? newPythonTurn();
  const dueAt = opts.budgetMs ? Date.now() + opts.budgetMs : Infinity;
  const empty = (error: string): RunPythonResult => ({ ok: false, stdout: '', stderr: error, outputs: [], error });
  const stopped = () => empty('The script was stopped.');
  /** Nobody waits for this job any more; a job that has not started yet is skipped. */
  let dropped = signal?.aborted === true;
  if (dropped) return stopped();
  let atTheFront = () => {};

  /** One try on one interpreter. */
  const attempt = async (h: WorkerHandle, restarted: boolean): Promise<ResultMessage & { limitMs?: number }> => {
    const id = ++seq;
    const files = (opts.files ?? []).map((f) => ({ name: f.name, bytes: f.bytes }));
    return new Promise((resolve) => {
      let hardTimer: ReturnType<typeof setTimeout> | undefined;
      let limitMs = 0;
      const settle = (msg: ResultMessage) => {
        if (!h.jobs.delete(id)) return;
        clearTimeout(hardTimer);
        signal?.removeEventListener('abort', onStop);
        resolve({ ...msg, ...(msg.timedOut ? { spent: true as const, limitMs } : {}) });
      };
      const end = (error: string, more: Partial<ResultMessage> = {}) => {
        settle(resultOf(id, error, { stdout: job.printed, spent: true, ...more }));
        void dropWorker(h);
      };
      // Still stuck past its limit (e.g. an un-interruptible native loop): end the process. What it printed until then
      // has already arrived.
      const killAfter = (ms: number, error: string, more: Partial<ResultMessage> = {}) => setTimeout(() => end(error, more), ms);
      // Nobody waits for what it has done so far.
      const onStop = () => end('The script was stopped.');
      const job: Job = {
        settle,
        started: false,
        printed: '',
        running: () => {
          job.started = true;
          if (dropped) return onStop();
          clearTimeout(hardTimer);
          const wanted = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS), waiting ? DEFAULT_TIMEOUT_MS : MAX_TIMEOUT_MS);
          limitMs = Math.min(wanted, Math.max(MIN_TIMEOUT_MS, dueAt - Date.now() - WRAP_UP_MS));
          tell(h, { type: 'go', id, limitMs });
          hardTimer = killAfter(limitMs + HARD_KILL_GRACE_MS, `Python execution timed out after ${limitMs}ms`, { timedOut: true });
        },
        ended: () => {
          clearTimeout(hardTimer);
          hardTimer = killAfter(WRAP_UP_MS, 'The script ran, but reading its files took too long.');
        }
      };
      h.jobs.set(id, job);
      hardTimer = killAfter(Math.min(PACKAGES_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, dueAt - Date.now() - MIN_TIMEOUT_MS)), 'The packages the script needs did not load in time.');
      signal?.addEventListener('abort', onStop, { once: true });
      const payload: RunMessage = { type: 'run', id, code: opts.code, files, kept: restarted ? [...turn.kept].map(([path, bytes]) => ({ path, bytes })) : [] };
      tell(h, payload);
    });
  };

  const run = async (): Promise<RunPythonResult> => {
    atTheFront();
    if (dropped) return stopped();
    const withheld = WITHHELD_IMPORT.exec(opts.code)?.[1];
    if (withheld) {
      return {
        ...empty(`The module “${withheld}” (PyMuPDF) is not available in this sandbox.`),
        summary: `${withheld} is not available`,
        missing: { name: withheld, why: 'absent', instead: INSTEAD_OF[withheld] }
      };
    }

    let result: ResultMessage & { limitMs?: number };
    let restarted = false;
    for (let tries = 1; ; tries += 1) {
      let h: WorkerHandle;
      const had = handle && !handle.dead && handle.turn === turn;
      try {
        h = await workerFor(turn);
      } catch (err) {
        return empty(`The Python runtime could not start: ${(err as Error)?.message || 'unknown error'}.`);
      }
      if (dropped) return stopped();
      restarted = turn.runs > 0 && !had;
      result = await attempt(h, restarted);
      // It died before the script began (an interpreter left broken by something earlier): nothing ran, so run it now.
      if (result.neverStarted && tries === 1 && !dropped) continue;
      // An interrupted run may have left half-run tasks behind: nobody inherits that interpreter.
      if ((result.spent || dropped) && !h.dead) await dropWorker(h);
      break;
    }
    turn.runs += 1;
    keepFiles(turn, result);

    const outputs: RunPythonOutput[] = result.outputs.map((o) => ({
      name: o.name,
      mimeType: mimeForName(o.name),
      bytes: o.bytes,
      ...(o.hash ? { hash: o.hash } : {}),
      ...(o.look ? { look: o.look } : {})
    }));
    const error = result.timedOut
      ? `The script ran longer than ${Math.round((result.limitMs ?? 0) / 1000)} s and was stopped. Python execution timed out.`
      : result.error;
    let stderr = (result.stderr || '').trimEnd();
    if (error && !stderr.includes(error)) stderr = stderr ? `${stderr}\n${error}` : error;
    const absent = result.missing?.why === 'absent' ? INSTEAD_OF[result.missing.name] : undefined;
    return {
      ok: !error,
      stdout: (result.stdout || '').trimEnd(),
      stderr,
      outputs,
      ...(error ? { error } : {}),
      ...(result.timedOut
        ? { timedOut: true as const, limitMs: result.limitMs, summary: `Ran out of time after ${Math.round((result.limitMs ?? 0) / 1000)} s` }
        : result.detail ? { summary: result.detail.summary, errorType: result.detail.type } : {}),
      ...(result.missing ? { missing: { ...result.missing, ...(absent ? { instead: absent } : {}) } } : {}),
      ...(result.value ? { value: result.value } : {}),
      ...(result.left?.length ? { left: result.left } : {}),
      ...(restarted ? { restarted: true as const } : {}),
      ...(result.all?.length ? { files: result.all } : {})
    };
  };

  waiting += 1;
  const mine = queue.then(() => {
    waiting -= 1;
    return run();
  });
  queue = mine.then(() => undefined, () => undefined);
  // A script on its own leaves no turn behind to end.
  if (!opts.turn) void mine.finally(() => endPythonTurn(turn)).catch(() => undefined);

  return new Promise<RunPythonResult>((resolve, reject) => {
    const leave = (outcome: RunPythonResult) => {
      dropped = true;
      resolve(outcome);
    };
    const inLine = setTimeout(
      () => leave({ ...empty('Python is busy with other scripts, so this one was not run.'), busy: true }),
      QUEUE_TIMEOUT_MS
    );
    const onStop = () => leave(stopped());
    signal?.addEventListener('abort', onStop, { once: true });
    atTheFront = () => clearTimeout(inLine);
    mine.then(resolve, reject).finally(() => {
      clearTimeout(inLine);
      signal?.removeEventListener('abort', onStop);
    });
  });
}
