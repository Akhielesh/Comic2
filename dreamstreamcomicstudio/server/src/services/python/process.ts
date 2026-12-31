// The operating-system process Python runs in. It is not the server: it gets none of the server's settings, may read only
// Pyodide's own files and the wheels we ship, may write nothing, may start no program or thread and has no network
// (python/worker.ts closes that before Python loads). Its memory has a limit of its own, and when the machine runs short
// it is the one that ends, not the server.

import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { pyodidePath, wheelDir } from './packages.js';
import { WORKER_SRC } from './worker.js';

/** What Python itself may hold. Past this a script gets a MemoryError. With its libraries the process stays under about 700 MB. */
export const PYTHON_MEMORY_MB = 448;
const PAGES_PER_MB = 16;

/**
 * When memory runs out, Linux ends the process with the highest score first. The shell gives itself the top score and
 * becomes Node, which keeps it. Elsewhere Node starts directly.
 */
const LAST_IN_LINE = ['/bin/sh', '-c', 'echo 1000 > /proc/self/oom_score_adj; exec "$0" "$@"'] as const;

/** Of the server's settings only these two are passed on: how a date reads here. */
const PASSED_ON = ['TZ', 'LANG'] as const;

/** `program` is there for the tests, which ask such a process what it can reach. */
export function startPythonProcess(program = WORKER_SRC): ChildProcess {
  const readable = [path.dirname(pyodidePath()), wheelDir()].filter((dir): dir is string => !!dir);
  const env = Object.fromEntries(PASSED_ON.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])));
  const [command, ...first] = process.platform === 'linux' ? [...LAST_IN_LINE, process.execPath] : [process.execPath];
  const child = spawn(
    command,
    [
      ...first,
      '--permission',
      ...readable.map((dir) => `--allow-fs-read=${dir}${path.sep}`),
      '--disallow-code-generation-from-strings',
      `--wasm-max-mem-pages=${PYTHON_MEMORY_MB * PAGES_PER_MB}`,
      '--max-old-space-size=256',
      '--input-type=commonjs',
      '-e',
      program
    ],
    // Files travel as bytes, so the messages are not JSON. Its own complaints go nowhere: they could quote a script.
    { env, cwd: readable[0], stdio: ['ignore', 'ignore', 'ignore', 'ipc'], serialization: 'advanced', windowsHide: true }
  );
  // It never keeps the server alive.
  child.unref();
  child.channel?.unref();
  return child;
}
