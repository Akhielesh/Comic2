// Sandboxed Python execution via Pyodide (CPython compiled to WASM), run inside a
// dedicated worker thread.
//
// The AI authors Python; THIS module runs it deterministically. Three properties matter,
// and the OLD design (one Pyodide instance on the main event-loop thread, default
// `jsglobals: globalThis`) violated them:
//
//   1. ISOLATION. With the default `jsglobals`, Python's `import js` exposed the host's
//      `globalThis` — i.e. `process.env` (every backend secret/API key), `require`, and
//      the host filesystem — and reused globals leaked one caller's variables into the
//      next caller's run. Here Python runs in a worker whose `process.env` is scrubbed to
//      an infra-only allowlist (no secrets), `jsglobals` is a curated set of harmless
//      built-ins (no `process`/`require`/`module`), and a worker serves ONE PERSON: a script
//      of anybody else, or of nobody known, starts in a new worker. Between two scripts of
//      the same person the variables, the files, the modules a script wrote itself, open
//      charts and what it did to its output are cleared. What else a script changed inside
//      Python (a setting of a library, an environment variable) lasts for that person's
//      own next scripts and for nobody else's.
//
//   2. LIVENESS. Pyodide runs Python synchronously; a tight loop (`while True: pass`) or a
//      native C loop pins the thread it runs on. On the main thread that froze the whole
//      backend for every user and no timer could fire to stop it. In a worker the main
//      thread stays free: it raises KeyboardInterrupt via the shared interrupt buffer at
//      the soft deadline and, if the worker is still stuck past a hard deadline, calls
//      `worker.terminate()` and respawns a clean one on the next call.
//
//   3. MEMORY. The server has 1 GiB for everything, and WebAssembly memory counts toward no
//      limit of Node's. So Python's memory, the files of a run and the text it prints each
//      have a limit of their own. A script that needs more gets Python's MemoryError or "No
//      space left", and a worker that has grown large is replaced, because its memory never
//      shrinks.
//
// Residual risk (documented in docs/infrastructure/SECURITY_FINDINGS.md): a determined
// escape could still reach the worker's own realm, but that realm has no secrets in its
// env and no application state — it is a throwaway with a kill switch, not the backend.
//
// COST: one worker at a time, loaded lazily (a first Pyodide load is ~10-30s on the server and
// packages fetch wheels from a CDN). A new worker for the next person need not repeat that: the
// first one hands over a copy of Python's memory as it is right after the start, before any
// script, and each later one begins from its own copy of that, so no script can change what
// the next person's Python begins with. Measured for print(1) by two people in turn: 0.3 s
// a script instead of 2 s, and on a quarter of a CPU, as the server has, 2 s instead of 12 s.
// We deliberately do NOT eagerly preload numpy/Pillow/pandas:
// Pyodide's WASM linear memory never shrinks once allocated, so preloading pandas would
// permanently pin ~500MB to the always-on container. Packages load on demand per run via
// `loadPackagesFromImports`, so a script that never touches pandas never pays for it.

import { Worker } from 'node:worker_threads';
import { createRequire } from 'node:module';

const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_TIMEOUT_MS = 30_000;
// Grace between the soft interrupt (KeyboardInterrupt) and a hard worker.terminate().
const HARD_KILL_GRACE_MS = 2_000;
const MAX_OUTPUT_BYTES = 20 * 1024 * 1024; // 20MB total cap across all produced files
const MAX_OUTPUT_FILES = 200; // copied out of the sandbox; the rest are only named
const INIT_TIMEOUT_MS = 90_000; // first load pulls CPython/WASM; be generous
// Each part of a job has its own limit, so a slow start or download never eats the script's time.
const QUEUE_TIMEOUT_MS = 60_000; // waiting behind other people's scripts
const PACKAGES_TIMEOUT_MS = 45_000; // fetching what the script imports
const MB = 1024 * 1024;
// Chosen for a server of 1 GiB, which also holds Node and the app.
const MAX_MEMORY_BYTES = 512 * MB; // Python's own memory, its packages included
const LARGE_MEMORY_BYTES = 300 * MB; // a worker left with more than this is replaced
const MAX_DISK_BYTES = 100 * MB; // files a run may have at one time, /tmp included
const MAX_PRINTED_BYTES = MB; // kept of stdout, and of stderr

export interface RunPythonFile {
  name: string;
  bytes: Uint8Array;
}

export interface RunPythonOutput {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface RunPythonResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  /** Files under /output, a file in a folder by its path there ("site/style.css"). */
  outputs: RunPythonOutput[];
  /** Files under /output that were not copied out: past the total size or the number of files. */
  leftOut?: { name: string; size: number }[];
  /** Files the script left anywhere else. They are gone by now. */
  outside?: string[];
  error?: string;
  /** The script was never started: others were still running when its wait ran out. */
  busy?: true;
}

// Env vars safe to forward to the Python worker: infra/proxy/locale only. Everything
// else (API keys, DB creds, tokens — anything secret) is withheld so a sandbox escape
// reads nothing useful out of `process.env`.
const SAFE_ENV = /^(PATH|HOME|LANG|LANGUAGE|LC_[A-Z]+|TZ|TMPDIR|TEMP|TMP|PWD|HTTPS?_PROXY|NO_PROXY|NODE_EXTRA_CA_CERTS|SSL_CERT_(FILE|DIR)|npm_config_https?_proxy)$/i;

const safeEnv = (): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string' && SAFE_ENV.test(k)) out[k] = v;
  }
  return out;
};

// Imports we refuse outright: PyMuPDF/fitz is AGPL (license hazard) and not a real
// Pyodide package anyway. Reject early with a clear message instead of a CDN miss.
const BANNED_IMPORT = /(^|\n)\s*(?:import\s+(?:fitz|pymupdf)\b|from\s+(?:fitz|pymupdf)\b)/;

const EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  py: 'text/x-python',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  ics: 'text/calendar',
  pdf: 'application/pdf',
  zip: 'application/zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4'
};

const mimeForName = (name: string): string => {
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1).toLowerCase() : '';
  return EXT_MIME[ext] || 'application/octet-stream';
};

// The worker program. Runs as CommonJS (eval:true) so `require('pyodide')` works both
// under tsx in dev and in the esbuild single-file bundle (where pyodide is external and
// installed in the image). It owns the Pyodide FS and does all staging/collection; the
// main thread only schedules, times out, and copies bytes across the postMessage bridge.
const WORKER_SRC = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const { loadPyodide } = require(workerData.pyodidePath);

// Swallow the late KeyboardInterrupt artifact Pyodide can emit after an interrupted
// run resolves; the run handler already reported the error and the worker is recycled.
process.on('unhandledRejection', () => {});

const INPUT_DIR = '/input';
const OUTPUT_DIR = '/output';
const HOME_DIR = '/home/pyodide';
const { maxOutputBytes: MAX_OUTPUT_BYTES, maxOutputFiles: MAX_OUTPUT_FILES } = workerData;
const { maxMemoryBytes: MAX_MEMORY_BYTES, maxDiskBytes: MAX_DISK_BYTES, maxPrintedBytes: MAX_PRINTED_BYTES } = workerData;
// Python itself with the packages it loaded, the system's own folders, and the two that are emptied on their own.
const NOT_SWEPT = new Set(['/lib', '/dev', '/proc', INPUT_DIR, OUTPUT_DIR]);
// Leftovers nobody asked for: caches and hidden settings folders.
const HOUSEKEEPING = /\/(?:\.|__pycache__|matplotlib-)/;

// Curated js-bridge globals: harmless built-ins only. No process/require/module/global,
// so Python's \`import js\` cannot reach host env, the filesystem, or the network.
const JSGLOBALS = {
  Object, Array, String, Number, Boolean, Math, JSON, Date, RegExp, Map, Set,
  Promise, Error, TextEncoder, TextDecoder, ArrayBuffer, Uint8Array, Uint8ClampedArray,
  Int8Array, Int16Array, Int32Array, Uint16Array, Uint32Array, Float32Array, Float64Array,
  DataView, console, setTimeout, clearTimeout
};

const baseName = (name) => {
  const cleaned = String(name || '').replace(/\\/g, '/');
  const last = cleaned.slice(cleaned.lastIndexOf('/') + 1).trim();
  return last || 'file';
};

// Every path under dir, a folder after what is in it. A link is named, never followed.
const pathsUnder = (fs, dir) => {
  const found = [];
  let entries = [];
  try { entries = fs.readdir(dir); } catch {}
  for (const entry of entries) {
    if (entry === '.' || entry === '..') continue;
    const path = (dir === '/' ? '' : dir) + '/' + entry;
    if (NOT_SWEPT.has(path)) continue;
    let stat;
    try { stat = fs.lstat(path); } catch { continue; }
    const folder = fs.isDir(stat.mode);
    if (folder) {
      // A folder the script locked would keep its files for the next run.
      try { fs.chmod(path, 0o777); } catch {}
      found.push(...pathsUnder(fs, path));
    }
    found.push({ path, folder, size: folder ? 0 : stat.size });
  }
  return found;
};

const remove = (fs, item) => {
  try { if (item.folder) fs.rmdir(item.path); else fs.unlink(item.path); } catch {}
};

const resetDir = (fs, dir) => {
  let stat = null;
  try { stat = fs.lstat(dir); } catch {}
  if (stat && !fs.isDir(stat.mode)) { fs.unlink(dir); stat = null; }
  if (!stat) return fs.mkdir(dir);
  fs.chmod(dir, 0o777);
  for (const item of pathsUnder(fs, dir)) remove(fs, item);
};

// Python asks for more memory here and turns a refusal into a MemoryError.
let memoryBytes = 0;
const grow = WebAssembly.Memory.prototype.grow;
WebAssembly.Memory.prototype.grow = function (pages) {
  const wanted = this.buffer.byteLength + pages * 65536;
  if (wanted > MAX_MEMORY_BYTES) throw new RangeError('The memory limit is reached.');
  const before = grow.call(this, pages);
  memoryBytes = wanted;
  return before;
};

let py;

const SILENCE = { write: (bytes) => bytes.length };

// What a script prints, kept up to a limit: a loop can print for as long as the script may run.
const printed = () => {
  const decoder = new TextDecoder();
  let text = '';
  let room = MAX_PRINTED_BYTES;
  let cut = false;
  return {
    write: (bytes) => {
      cut = cut || bytes.length > room;
      if (room > 0) text += decoder.decode(bytes.subarray(0, room), { stream: true });
      room = Math.max(0, room - bytes.length);
      return bytes.length;
    },
    text: () => (cut ? text + '\n(The script printed more than this. The rest was not kept.)' : text)
  };
};

// The files of a run are held outside Python's memory, so they are counted on their own. ENOSPC is 51 here.
let diskBytes = 0;
const limitDisk = (fs) => {
  const files = fs.filesystems.MEMFS.ops_table.file.stream;
  const write = files.write;
  files.write = (stream, buffer, offset, length, position, canOwn) => {
    const more = Math.max(0, position + length - stream.node.usedBytes);
    // Counted again before saying no: files may have been deleted or written over since.
    if (diskBytes + more > MAX_DISK_BYTES) diskBytes = pathsUnder(fs, '/').concat(pathsUnder(fs, OUTPUT_DIR)).reduce((sum, f) => sum + f.size, 0);
    if (diskBytes + more > MAX_DISK_BYTES) throw new fs.ErrnoError(51);
    diskBytes += more;
    return write(stream, buffer, offset, length, position, canOwn);
  };
};

// The script is the main module, as it is when Python runs a file: what stands under if __name__ == "__main__" runs.
const NEW_MAIN = [
  'import sys, types',
  'sys.modules["__main__"] = types.ModuleType("__main__")',
  'vars(sys.modules["__main__"])'
].join('\n');

// A last line without a line break is still inside Python when the script ends.
const FLUSH = [
  'import sys',
  'for stream in (sys.stdout, sys.stderr, sys.__stdout__, sys.__stderr__):',
  '    try:',
  '        stream.flush()',
  '    except Exception:',
  '        pass'
].join('\n');

// Python stays loaded for the same person's next script. What this one left in it goes: its variables, its open charts
// and chart style (the next would draw over them), modules from files it wrote (the next may write a new helpers.py),
// and output streams it replaced or closed.
const TIDY = [
  NEW_MAIN,
  'import io',
  'if "matplotlib.pyplot" in sys.modules:',
  '    sys.modules["matplotlib.pyplot"].close("all")',
  '    sys.modules["matplotlib"].rc_file_defaults()',
  'def written(module):',
  '    places = [getattr(module, "__file__", None), *(getattr(module, "__path__", None) or [])]',
  '    return any(place and not str(place).startswith("/lib/") for place in places)',
  // All are found before the first one goes: a folder of modules asks for the folder above it.
  'for name in [name for name, module in list(sys.modules.items()) if written(module)]:',
  '    del sys.modules[name]',
  FLUSH,
  'for fd, name in ((1, "stdout"), (2, "stderr")):',
  '    stream = io.open(fd, "w", buffering=1, encoding="utf-8", errors="backslashreplace", closefd=False)',
  '    setattr(sys, name, stream)',
  '    setattr(sys, "__" + name + "__", stream)'
].join('\n');

/** Run a few lines of our own beside the script's names. */
const python = (code) => {
  const own = py.toPy({});
  try { return py.runPython(code, { globals: own }); } finally { own.destroy(); }
};

// The first worker starts Python the long way and hands over a copy of its memory, taken before any script ran. The
// next ones begin from that. The copy also holds where the random numbers begin, so they get a new seed.
const start = async () => {
  if (workerData.memory) {
    // Python begins from a copy that is this worker's own. The one handed from worker to worker is let go of before any
    // script runs, so every person's Python begins the same.
    const own = new Uint8Array(workerData.memory);
    delete workerData.memory;
    try {
      py = await loadPyodide({ jsglobals: JSGLOBALS, _loadSnapshot: own });
      python('import random\nrandom.seed()');
      return undefined;
    } catch { /* the long way still works */ }
  }
  py = await loadPyodide({ jsglobals: JSGLOBALS, _makeSnapshot: true });
  try {
    const memory = py.makeMemorySnapshot();
    const handed = new Uint8Array(new SharedArrayBuffer(memory.length)); // handed on without copying it again
    handed.set(memory);
    return handed;
  } catch { return undefined; }
};

// A crash in compiled code (a script that calls itself too deep, for one) ends Python without an answer to whoever
// waits for it. It is told here, so nobody waits for the time limit. Set for one script at a time: one promise for the
// life of the worker would hold on to the files of every script that ever waited on it.
let onCrash = () => {};

(async () => {
  const memory = await start();
  limitDisk(py.FS);
  // Neutralize the default stdout/stderr: in a worker thread Node's fd-backed writer
  // throws (the worker's stdout has no real fd). Per-run capture is installed below.
  py.setStdout(SILENCE);
  py.setStderr(SILENCE);
  py.setInterruptBuffer(workerData.interruptBuffer);
  py._api.on_fatal = (err) => onCrash(err);
  parentPort.postMessage({ type: 'ready', memory });
})().catch((err) => {
  parentPort.postMessage({ type: 'init-error', error: (err && err.message) || String(err) });
});

const job = async (msg, stdout, stderr) => {
  const fs = py.FS;
  let error;
  // Whether another script may run in this worker.
  let interrupted = false;
  const outputs = [];
  const leftOut = [];
  const outside = [];

  // Stage input files and a clean /output BEFORE capturing stdout (package-loader logs
  // write to the real console, not the script's captured stdout).
  try {
    resetDir(fs, INPUT_DIR);
    resetDir(fs, OUTPUT_DIR);
  } catch {
    // Say so at once and start over with a new worker, instead of leaving the caller to wait.
    return { error: 'The sandbox could not be prepared.', interrupted: true };
  }
  for (const f of msg.files || []) {
    try { fs.writeFile(INPUT_DIR + '/' + baseName(f.name), f.bytes); } catch {}
  }
  // Keep stdout/stderr silenced across the package load (its "Loading X" logs would
  // otherwise hit the invalid fd), then install the capturing handlers for the run.
  try { await py.loadPackagesFromImports(msg.code); } catch {}
  parentPort.postMessage({ type: 'running', id: msg.id });

  // What is on the disk before the script starts: anything else is its own. It starts in /output, so a bare
  // name such as "report.csv" is a file for the person too.
  const before = new Set(pathsUnder(fs, '/').map((item) => item.path));
  try { fs.chdir(OUTPUT_DIR); } catch {}
  diskBytes = 0;

  const names = python(NEW_MAIN);
  py.setStdout(stdout);
  py.setStderr(stderr);
  try {
    await py.runPythonAsync(msg.code, { globals: names });
  } catch (err) {
    // sys.exit() and sys.exit(0) are how a script says that it is done.
    const done = err && err.type === 'SystemExit' && /(?:^|\n)SystemExit(?:: (?:0|None))?\s*$/.test(err.message);
    if (!done) error = (err && err.message) || String(err);
    interrupted = /KeyboardInterrupt/.test(error);
  }
  names.destroy();
  try { python(FLUSH); } catch {}
  // Back to silence so the next run's package load can't hit the invalid fd.
  py.setStdout(SILENCE);
  py.setStderr(SILENCE);
  // Python that cannot be put in order again is not used again.
  try { python(TIDY); } catch { interrupted = true; }

  try { fs.chdir(HOME_DIR); } catch {}
  let totalBytes = 0;
  for (const item of pathsUnder(fs, OUTPUT_DIR)) {
    const name = item.path.slice(OUTPUT_DIR.length + 1);
    if (item.folder || /(?:^|\/)__pycache__\//.test(name)) continue;
    if (outputs.length >= MAX_OUTPUT_FILES || totalBytes + item.size > MAX_OUTPUT_BYTES) {
      leftOut.push({ name, size: item.size });
      continue;
    }
    let bytes;
    try { bytes = new Uint8Array(fs.readFile(item.path, { encoding: 'binary' })); }
    catch { continue; }
    totalBytes += bytes.length;
    outputs.push({ name, bytes });
  }

  // The same instance serves this person's next script: the files this one left go with it.
  for (const item of pathsUnder(fs, '/')) {
    if (before.has(item.path)) continue;
    if (!item.folder && !HOUSEKEEPING.test(item.path)) outside.push(item.path);
    remove(fs, item);
  }
  try { resetDir(fs, INPUT_DIR); } catch {}
  try { resetDir(fs, OUTPUT_DIR); } catch {}

  return { error, outputs, leftOut, outside, interrupted, memoryBytes };
};

parentPort.on('message', async (msg) => {
  if (!msg || msg.type !== 'run') return;
  const stdout = printed();
  const stderr = printed();
  const result = await new Promise((resolve, reject) => {
    onCrash = reject;
    job(msg, stdout, stderr).then(resolve, reject);
  }).catch((err) => ({ error: 'Python crashed: ' + ((err && err.message) || err), interrupted: true }));
  onCrash = () => {};
  parentPort.postMessage({ outputs: [], ...result, type: 'result', id: msg.id, stdout: stdout.text(), stderr: stderr.text() });
});
`;

interface RunMessage {
  type: 'run';
  id: number;
  code: string;
  files: RunPythonFile[];
}

interface ResultMessage {
  type: 'result';
  id: number;
  stdout: string;
  stderr: string;
  error?: string;
  outputs: { name: string; bytes: Uint8Array }[];
  leftOut?: { name: string; size: number }[];
  outside?: string[];
  /** The worker must not run another script. */
  interrupted: boolean;
  /** How large Python's memory has grown. It never shrinks. */
  memoryBytes?: number;
}

/** The packages are in and the script itself starts now. */
interface RunningMessage {
  type: 'running';
  id: number;
}

interface WorkerHandle {
  worker: Worker;
  ready: Promise<void>;
  interruptBuffer: Uint8Array;
  pending: Map<number, (msg: ResultMessage) => void>;
  started: Map<number, () => void>;
  /** Set when the worker is poisoned (init/exit error or an interrupted run) → recycle. */
  dead: boolean;
  /** Whose scripts it has run. Not set: it has run none, so it is anybody's. */
  owner?: Owner;
}

type Owner = string | symbol;

const resolvePyodidePath = (): string => createRequire(import.meta.url).resolve('pyodide');

let handle: WorkerHandle | null = null;
/** Python's memory right after its first start. Each later worker begins from its own copy of it. */
let freshMemory: Uint8Array | undefined;
let seq = 0;

function spawnWorker(): WorkerHandle {
  const interruptBuffer = new Uint8Array(new SharedArrayBuffer(1));
  const worker = new Worker(WORKER_SRC, {
    eval: true,
    env: safeEnv(), // scrubbed: no secrets reach the sandbox
    workerData: {
      pyodidePath: resolvePyodidePath(),
      interruptBuffer,
      memory: freshMemory,
      maxOutputBytes: MAX_OUTPUT_BYTES,
      maxOutputFiles: MAX_OUTPUT_FILES,
      maxMemoryBytes: MAX_MEMORY_BYTES,
      maxDiskBytes: MAX_DISK_BYTES,
      maxPrintedBytes: MAX_PRINTED_BYTES
    },
    resourceLimits: { maxOldGenerationSizeMb: 512 }
  });
  const pending = new Map<number, (msg: ResultMessage) => void>();
  const h: WorkerHandle = { worker, ready: Promise.resolve(), interruptBuffer, pending, started: new Map(), dead: false };

  h.ready = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Python runtime failed to start in time.')), INIT_TIMEOUT_MS);
    worker.once('message', (m: { type: string; error?: string; memory?: Uint8Array }) => {
      clearTimeout(timer);
      if (m?.type === 'ready') {
        freshMemory = m.memory ?? freshMemory;
        resolve();
      } else reject(new Error(m?.error || 'Python runtime failed to start.'));
    });
  });

  worker.on('message', (m: ResultMessage | RunningMessage) => {
    if (m?.type === 'result') h.pending.get(m.id)?.(m);
    else if (m?.type === 'running') h.started.get(m.id)?.();
  });
  const fail = () => {
    h.dead = true;
    for (const resolve of h.pending.values()) {
      resolve({ type: 'result', id: -1, stdout: '', stderr: '', error: 'The Python runtime stopped unexpectedly.', outputs: [], interrupted: true });
    }
    h.pending.clear();
  };
  worker.on('error', fail);
  worker.on('exit', (code) => { if (code !== 0) fail(); });
  worker.unref(); // never keep the process alive on this worker alone

  return h;
}

/** The worker for a script of this person: the one that is there if it is theirs or nobody's yet, else a new one. */
async function getWorker(owner: Owner): Promise<WorkerHandle> {
  if (handle && !handle.dead && (handle.owner ?? owner) === owner) {
    try {
      await handle.ready;
      return handle;
    } catch {
      // init failed — fall through to respawn
    }
  }
  if (handle) {
    try { await handle.worker.terminate(); } catch { /* ignore */ }
  }
  handle = spawnWorker();
  await handle.ready;
  return handle;
}

async function recycle(h: WorkerHandle): Promise<void> {
  h.dead = true;
  if (handle === h) handle = null;
  try { await h.worker.terminate(); } catch { /* ignore */ }
}

// Serialize runs: one worker, one Pyodide instance with shared FS/sys.modules. Two
// concurrent runs would corrupt each other, so each call chains onto the previous one.
let queue: Promise<unknown> = Promise.resolve();

/**
 * Run AI-authored Python in the sandbox. Input files land in `/input/<name>`; files the
 * code writes to `/output/` (where it starts, folders included) are returned as bytes with an
 * inferred MIME type. The files it left are then removed: no run finds another run's report.
 *
 * `owner` is the person the script is for. Only their own scripts share a worker, one after the other; a script without
 * an owner shares one with nobody.
 *
 * `timeoutMs` is the script's own time. Once `signal` aborts nobody waits for the result: a script
 * still in line is never started, and a running one is interrupted so the next can go.
 */
export async function runPython(opts: {
  code: string;
  files?: RunPythonFile[];
  owner?: string | symbol;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<RunPythonResult> {
  const { signal } = opts;
  const owner: Owner = opts.owner ?? Symbol('nobody');
  const empty = (error: string): RunPythonResult => ({ ok: false, stdout: '', stderr: error, outputs: [], error });
  const stopped = () => empty('The script was stopped.');
  /** Nobody waits for this job any more; a job that has not started yet is skipped. */
  let dropped = signal?.aborted === true;
  if (dropped) return stopped();
  let atTheFront = () => {};

  const run = async (): Promise<RunPythonResult> => {
    atTheFront();
    if (dropped) return stopped();
    if (BANNED_IMPORT.test(opts.code)) {
      return empty('The module “fitz” / “PyMuPDF” is not available in this sandbox.');
    }

    const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS));

    let h: WorkerHandle;
    try {
      h = await getWorker(owner);
    } catch (err) {
      return empty(`The Python runtime could not start: ${(err as Error)?.message || 'unknown error'}.`);
    }
    if (dropped) return stopped();
    h.owner = owner;
    h.interruptBuffer[0] = 0;

    const id = ++seq;
    const files = (opts.files ?? []).map((f) => ({ name: f.name, bytes: f.bytes }));

    const result = await new Promise<ResultMessage>((resolve) => {
      const settle = (msg: ResultMessage) => {
        clearTimeout(softTimer);
        clearTimeout(hardTimer);
        signal?.removeEventListener('abort', onStop);
        h.pending.delete(id);
        h.started.delete(id);
        resolve(msg);
      };
      // Still stuck past its limit (e.g. an un-interruptible native loop): kill the worker. A fresh
      // one spawns on the next call.
      const killAfter = (ms: number, error: string) => setTimeout(() => {
        void recycle(h);
        settle({ type: 'result', id, stdout: '', stderr: '', error, outputs: [], interrupted: true });
      }, ms);
      const interrupt = () => { h.interruptBuffer[0] = 2; };
      const onStop = () => {
        interrupt();
        clearTimeout(hardTimer);
        hardTimer = killAfter(HARD_KILL_GRACE_MS, 'The script was stopped.');
      };
      let softTimer: ReturnType<typeof setTimeout> | undefined;
      let hardTimer = killAfter(PACKAGES_TIMEOUT_MS, 'The packages the script needs did not load in time.');
      h.pending.set(id, settle);
      h.started.set(id, () => {
        if (dropped) return interrupt();
        clearTimeout(hardTimer);
        softTimer = setTimeout(interrupt, timeoutMs);
        hardTimer = killAfter(timeoutMs + HARD_KILL_GRACE_MS, `Python execution timed out after ${timeoutMs}ms`);
      });
      signal?.addEventListener('abort', onStop, { once: true });
      const payload: RunMessage = { type: 'run', id, code: opts.code, files };
      h.worker.postMessage(payload);
    });

    // A run that had to be interrupted may have left the interpreter in an odd state
    // (half-run async tasks). Throw the instance away so the next caller starts clean. One that has
    // grown large goes too: the memory only comes back with it.
    if ((result.interrupted || (result.memoryBytes ?? 0) > LARGE_MEMORY_BYTES) && !h.dead) void recycle(h);

    const outputs: RunPythonOutput[] = result.outputs.map((o) => ({ name: o.name, mimeType: mimeForName(o.name), bytes: o.bytes }));
    let stderr = result.stderr || '';
    if (result.error && !stderr.includes(result.error)) {
      stderr += stderr && !stderr.endsWith('\n') ? '\n' : '';
      stderr += result.error;
    }
    return {
      ok: !result.error,
      stdout: (result.stdout || '').trimEnd(),
      stderr: stderr.trimEnd(),
      outputs,
      ...(result.leftOut?.length ? { leftOut: result.leftOut } : {}),
      ...(result.outside?.length ? { outside: result.outside } : {}),
      error: result.error
    };
  };

  const result = queue.then(run, run);
  queue = result.then(() => undefined, () => undefined);

  return new Promise<RunPythonResult>((resolve, reject) => {
    const leave = (outcome: RunPythonResult) => {
      dropped = true;
      resolve(outcome);
    };
    const waiting = setTimeout(
      () => leave({ ...empty('Python is busy with other scripts, so this one was not run.'), busy: true }),
      QUEUE_TIMEOUT_MS
    );
    const onStop = () => leave(stopped());
    signal?.addEventListener('abort', onStop, { once: true });
    atTheFront = () => clearTimeout(waiting);
    result.then(resolve, reject).finally(() => {
      clearTimeout(waiting);
      signal?.removeEventListener('abort', onStop);
    });
  });
}
