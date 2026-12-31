// The program of the Python process (python/process.ts): one interpreter, one script at a time. Runs as CommonJS from the
// command line, so `require` is here for the start and gone before a script runs. The host (pyodideRunner.ts) schedules,
// times out and decides whose interpreter this is; here a script is staged, run and its files are collected.
//
// Everything a script could reach beyond Python is closed before Python loads (closeDoors) or before the first script
// (seal). The process around it holds as well: it may read two folders, write nothing and start nothing.

export const WORKER_SRC = String.raw`
const { createHash } = require('node:crypto');
const { constants, readFileSync } = require('node:fs');
const path = require('node:path');

const send = process.send.bind(process);
// Nothing outlives the server.
process.on('disconnect', () => process.exit(0));
// A late KeyboardInterrupt can surface here after an interrupted run was already answered; the host replaces this process.
process.on('unhandledRejection', () => {});

const closed = () => { throw new Error('This is not available to a script.'); };

/** No connection of any kind, no other program, no signal to another process. */
const closeDoors = () => {
  const net = require('node:net');
  net.Socket.prototype.connect = net.Server.prototype.listen = closed;
  const dgram = require('node:dgram');
  dgram.createSocket = closed;
  for (const name of ['bind', 'connect', 'send']) dgram.Socket.prototype[name] = closed;
  const dns = require('node:dns');
  for (const from of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype]) {
    for (const name of Object.getOwnPropertyNames(from)) {
      if (name !== 'constructor' && typeof from[name] === 'function') try { from[name] = closed; } catch {}
    }
  }
  // Pyodide's system() asks for a shell. 127 is what a shell says about a program that is not there.
  require('node:child_process').spawnSync = () => ({ status: 127, signal: null });
  require('node:module').syncBuiltinESMExports();
  for (const name of ['fetch', 'WebSocket', 'EventSource', 'Request', 'Response']) {
    Object.defineProperty(globalThis, name, { value: undefined, configurable: true, writable: true });
  }
  process.kill = closed;
  // Pyodide reads the names of the file flags this way, and the permissions of this process refuse the original.
  process.binding = (name) => (name === 'constants' ? { fs: constants } : closed());
};

/** What was needed to load Python and never again. */
const seal = () => {
  for (const name of ['binding', '_linkedBinding', 'getBuiltinModule', 'dlopen', 'send', 'disconnect']) process[name] = closed;
  for (const name of ['require', 'module', 'exports', '__filename', '__dirname']) delete globalThis[name];
  // Scripts get their packages from the list below. This stands in for the runtime's own controls.
  py.unregisterJsModule('pyodide_js');
  py.registerJsModule('pyodide_js', {
    _api: { config: { enableRunUntilComplete: true } },
    loadPackage: async () => {},
    loadPackagesFromImports: async () => {}
  });
};

/**
 * Python asks this between its steps whether to stop. It says so once, when the script's time is up; a script that goes
 * on all the same is ended by the host.
 */
const clock = {
  due: Infinity,
  rang: false,
  start(ms) { this.due = Date.now() + ms; this.rang = false; },
  stop() { this.due = Infinity; },
  get 0() {
    if (Date.now() < this.due) return 0;
    this.due = Infinity;
    this.rang = true;
    return 2;
  },
  set 0(_) {}
};

let limits;
const INPUT_DIR = '/input';
const OUTPUT_DIR = '/output';
const WORK_DIR = '/work';

// What Python's "import js" can see: harmless built-ins only. No process, require, module or global.
const JSGLOBALS = {
  Object, Array, String, Number, Boolean, Math, JSON, Date, RegExp, Map, Set,
  Promise, Error, TextEncoder, TextDecoder, ArrayBuffer, Uint8Array, Uint8ClampedArray,
  Int8Array, Int16Array, Int32Array, Uint16Array, Uint32Array, Float32Array, Float64Array,
  DataView, console, setTimeout, clearTimeout
};

/** What a script prints, kept from both ends: the start says what it did, the end holds the result. */
const capture = (limit, onText) => {
  const decoder = new TextDecoder();
  let head = '';
  let tail = '';
  let cut = 0;
  const add = (s) => {
    if (!s) return;
    if (onText) onText(s);
    if (head.length < limit) {
      const room = limit - head.length;
      head += s.slice(0, room);
      s = s.slice(room);
    }
    tail += s;
    if (tail.length > limit * 2) {
      cut += tail.length - limit;
      tail = tail.slice(-limit);
    }
  };
  return {
    write: (bytes) => { add(decoder.decode(bytes, { stream: true })); return bytes.length; },
    text: () => {
      add(decoder.decode());
      const over = Math.max(0, tail.length - limit);
      const end = over ? tail.slice(-limit) : tail;
      return cut + over ? head + '\n[' + (cut + over) + ' characters left out]\n' + end : head + end;
    }
  };
};
const SILENT = { write: (bytes) => bytes.length };

const baseName = (name) => {
  const cleaned = String(name || '').replace(/\\/g, '/');
  return cleaned.slice(cleaned.lastIndexOf('/') + 1).trim() || 'file';
};

let py;
/** The harness functions (harness.ts). */
let py_;
/** import name -> package name, over Pyodide's own list and ours. */
const packageOf = new Map();
const dependsOn = new Map();

/** Files of Pyodide's own list that are fetched by the host when they are first needed. */
let isHere = () => true;

const start = async ({ pyodidePath, wheels, withheld, harness, limits: given }) => {
  limits = given;
  closeDoors();
  const { loadPyodide } = require(pyodidePath);
  const dir = path.dirname(pyodidePath);
  const lock = JSON.parse(readFileSync(path.join(dir, 'pyodide-lock.json'), 'utf8'));
  // The harness answers for micropip itself: there is nothing to install from.
  for (const name of [...withheld, 'micropip']) delete lock.packages[name];
  for (const w of wheels) {
    lock.packages[w.name] = {
      name: w.name, version: w.version, file_name: w.path, install_dir: 'site', sha256: w.sha256,
      package_type: 'package', imports: w.imports, depends: w.depends, unvendored_tests: false
    };
  }
  for (const [name, p] of Object.entries(lock.packages)) {
    dependsOn.set(name, p.depends || []);
    if (/-tests$/.test(name)) continue;
    for (const i of p.imports || []) if (!packageOf.has(i) || packageOf.get(i) !== i) packageOf.set(i, name);
  }
  const { accessSync } = require('node:fs');
  isHere = (name) => {
    try {
      accessSync(path.resolve(dir, lock.packages[name].file_name));
      return true;
    } catch {
      return false;
    }
  };
  py = await loadPyodide({
    jsglobals: JSGLOBALS,
    lockFileContents: lock,
    packageCacheDir: dir,
    env: { MPLBACKEND: 'AGG', PYTHONIOENCODING: 'utf-8' }
  });
  // The default writers go to this process's own output, which nobody reads. Each run installs its own.
  py.setStdout(SILENT);
  py.setStderr(SILENT);
  // Nobody types here: input() reads the end of the text at once and says so.
  py.setStdin({ stdin: () => null });
  py.setInterruptBuffer(clock);
  seal();
  const scope = py.toPy({});
  py.runPython(harness, { globals: scope, filename: '<harness>' });
  py_ = Object.fromEntries(['scan', 'warm', 'run', 'changed', 'look'].map((name) => [name, scope.get(name)]));
  send({ type: 'ready' });
};

/** What the host is asked for and answers: the packages a script needs, and the word to start it. */
const answers = new Map();
const ask = (type, id, more) => new Promise((resolve) => {
  answers.set(id, resolve);
  send({ type, id, ...more });
});

/** Load packages with what they depend on; the names that did not arrive come back. A failed download never throws. */
const load = async (names, id) => {
  const wanted = [...new Set(names)].filter((n) => !(n in py.loadedPackages));
  if (!wanted.length) return [];
  const all = new Set();
  const add = (name) => {
    if (all.has(name)) return;
    all.add(name);
    (dependsOn.get(name) || []).forEach(add);
  };
  wanted.forEach(add);
  const away = [...all].filter((n) => !isHere(n));
  if (away.length) await ask('fetch', id, { names: away });
  const quiet = { messageCallback: () => {}, errorCallback: () => {} };
  try { await py.loadPackage(wanted, quiet); } catch {}
  return [...all].filter((name) => !(name in py.loadedPackages));
};

const top = (name) => String(name).split('.')[0];

const stage = (msg) => {
  const fs = py.FS;
  for (const f of msg.files || []) {
    try { fs.writeFile(INPUT_DIR + '/' + baseName(f.name), f.bytes); } catch {}
  }
  // Only on an interpreter that is new to this turn: the files earlier scripts of the same answer left.
  for (const f of msg.kept || []) {
    try {
      fs.mkdirTree(f.path.slice(0, f.path.lastIndexOf('/')) || '/');
      fs.writeFile(f.path, f.bytes);
    } catch {}
  }
};

const execute = async (msg, id, ms) => {
  // Printed text also goes to the host as it comes, so a script that has to be stopped by force still shows it.
  let waiting = '';
  let sent = 0;
  let last = 0; // the first words go at once
  const forward = (s) => {
    if (sent >= limits.stream) return;
    waiting += s;
    if (waiting.length < 2048 && Date.now() - last < 250) return;
    send({ type: 'printed', id, text: waiting });
    sent += waiting.length;
    waiting = '';
    last = Date.now();
  };
  const out = capture(limits.printed, forward);
  const err = capture(limits.printed);
  py.setStdout({ write: out.write });
  py.setStderr({ write: err.write });
  let result;
  try {
    clock.start(ms);
    result = JSON.parse(await py_.run(msg.code));
  } catch (e) {
    // The harness answers for every Python error, so this is the interpreter itself giving up.
    result = { error: { type: 'Error', text: 'The Python runtime stopped unexpectedly.', summary: 'The script did not finish' }, value: '', spent: true };
  } finally {
    clock.stop();
    try {
      py.setStdout(SILENT);
      py.setStderr(SILENT);
    } catch {}
  }
  return { ...result, stdout: out.text(), stderr: err.text() };
};

/** The files this run made or changed. Those over a limit are named with their size, never dropped without a word. */
const collect = async (id) => {
  const fs = py.FS;
  const { changed, all } = JSON.parse(py_.changed());
  const outputs = [];
  const kept = [];
  const left = [];
  let total = 0;
  for (const f of changed) {
    const mine = f.path.startsWith(OUTPUT_DIR + '/');
    const name = mine ? f.path.slice(OUTPUT_DIR.length + 1) : f.path;
    if (total + f.bytes > limits.bytes || (mine && outputs.length >= limits.files)) {
      if (mine) left.push({ name, bytes: f.bytes, reason: outputs.length >= limits.files ? 'many' : 'large' });
      continue;
    }
    let bytes;
    try { bytes = new Uint8Array(fs.readFile(f.path, { encoding: 'binary' })); } catch { continue; }
    total += bytes.length;
    if (mine) outputs.push({ name, path: f.path, bytes, hash: createHash('sha1').update(bytes).digest('hex') });
    else kept.push({ path: f.path, bytes });
  }
  if (outputs.length) {
    const kinds = outputs.map((o) => o.name.toLowerCase());
    const readers = [];
    if (kinds.some((n) => /\.xls[xm]$/.test(n))) readers.push('openpyxl');
    if (kinds.some((n) => n.endsWith('.pdf'))) readers.push('pypdf');
    await load(readers.filter((n) => dependsOn.has(n)), id);
    try {
      const seen = JSON.parse(py_.look(JSON.stringify(outputs.slice(0, limits.looks).map((o) => o.path))));
      for (const o of outputs) if (seen[o.path]) o.look = seen[o.path];
    } catch {}
  }
  return { outputs, kept, left, all };
};

const NOTHING = { outputs: [], kept: [], left: [], all: [] };

const run = async (msg) => {
  const id = msg.id;
  let result;
  let files = NOTHING;
  let ms = 0;
  const execution = async () => {
    const done = await execute(msg, id, ms);
    if (clock.rang) done.timedOut = true;
    return done;
  };
  try {
    stage(msg);
    const need = JSON.parse(py_.scan(msg.code));
    // A script that tries names one by one ("is it here?") gets the first few loaded, not everything it can think of.
    const packages = [...need.modules.map(top), ...need.needs].map((n) => packageOf.get(n));
    const byName = (n) => packageOf.get(n) || (dependsOn.has(n.toLowerCase().replace(/_/g, '-')) ? n.toLowerCase().replace(/_/g, '-') : undefined);
    packages.push(...new Set(need.named.map(byName).filter(Boolean).slice(0, limits.named)));
    await load(packages.filter(Boolean), id);
    const loaded = new Set([...packageOf].filter(([, p]) => p in py.loadedPackages).map(([i]) => i));
    py_.warm(JSON.stringify([...new Set([...need.modules, ...need.maybe])].filter((n) => loaded.has(top(n)))));
    // The script's own time starts now, and the host says how much it has.
    ({ limitMs: ms } = await ask('running', id));

    const began = Date.now();
    result = await execution();
    // A library reached for a package the script never named. Load it and run once more, unless the first try already
    // left files behind.
    const lost = result.error && result.error.name ? packageOf.get(top(result.error.name)) : undefined;
    if (lost && !(lost in py.loadedPackages) && !JSON.parse(py_.changed()).changed.length) {
      const late = await load([lost], id);
      ms -= Date.now() - began;
      if (!late.length && ms > 0) result = await execution();
    }
  } catch (e) {
    result = { error: { type: 'Error', text: (e && e.message) || String(e), summary: 'The script did not finish' }, value: '', stdout: '', stderr: '', spent: true };
  }
  send({ type: 'ended', id });
  try { files = await collect(id); } catch {}
  const missing = result.error && result.error.name ? top(result.error.name) : undefined;
  const known = missing && (packageOf.has(missing) || dependsOn.has(missing.toLowerCase()));
  send({
    type: 'result', id, stdout: result.stdout, stderr: result.stderr, value: result.value || '',
    error: result.error ? result.error.text : undefined, detail: result.error || undefined,
    missing: missing ? { name: missing, why: known ? 'download' : 'absent' } : undefined,
    ...(result.timedOut ? { timedOut: true } : {}), ...(result.spent ? { spent: true } : {}), ...files
  });
};

process.on('message', (msg) => {
  if (msg.type === 'start') {
    start(msg).catch((err) => send({ type: 'init-error', error: (err && err.message) || String(err) }));
  } else if (msg.type === 'run') {
    void run(msg);
  } else {
    const resolve = answers.get(msg.id);
    answers.delete(msg.id);
    if (resolve) resolve(msg);
  }
});
`;
