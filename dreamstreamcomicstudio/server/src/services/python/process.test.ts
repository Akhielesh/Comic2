// @vitest-environment node
// What the Python process itself may do, whatever runs in it. python/worker.ts closes more before Python loads; this is
// the wall around that. The programs here are JavaScript, so nothing of Python stands between them and the process.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { startPythonProcess } from './process.js';
import { pyodidePath } from './packages.js';

const dir = mkdtempSync(path.join(tmpdir(), 'python-process-'));
const secret = path.join(dir, 'secret.txt');
writeFileSync(secret, 'kept-by-the-server');
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Run expressions there, each on its own: its value, or the code of what it threw. */
const ask = async (expressions: Record<string, string>): Promise<Record<string, unknown>> => {
  const tries = Object.entries(expressions).map(([name, js]) => `try { out[${JSON.stringify(name)}] = ${js}; } catch (e) { out[${JSON.stringify(name)}] = e.code || e.name; }`);
  const child = startPythonProcess(`const out = {}; ${tries.join('\n')}\nprocess.send(out);`);
  const answer = await new Promise<Record<string, unknown>>((resolve, reject) => {
    child.once('message', (m) => resolve(m as Record<string, unknown>));
    child.once('error', reject);
    child.once('exit', (code) => reject(new Error(`ended with ${code}`)));
  });
  child.kill('SIGKILL');
  return answer;
};

describe('the process Python runs in', () => {
  it('has none of the server’s settings', async () => {
    process.env.PYTHON_PROCESS_TEST = 'kept-by-the-server';
    const { names } = await ask({ names: 'Object.keys(process.env)' });
    delete process.env.PYTHON_PROCESS_TEST;
    expect((names as string[]).filter((n) => !/^(TZ|LANG|NODE_CHANNEL_\w+|PWD|OLDPWD|SHLVL|_)$/.test(n))).toEqual([]);
  });

  it.runIf(process.platform === 'linux')('is the first to go when the machine runs out of memory', async () => {
    const child = startPythonProcess('process.send(1); setInterval(() => {}, 1000)');
    await new Promise((resolve) => child.once('message', resolve));
    expect(readFileSync(`/proc/${child.pid}/oom_score_adj`, 'utf8').trim()).toBe('1000');
    child.kill('SIGKILL');
  });

  it('the image keeps the server’s own settings from every other process', () => {
    expect(readFileSync(path.resolve('Dockerfile.cloudflare'), 'utf8')).toMatch(/^RUN chmod 0711 "\$\(command -v node\)"$/m);
  });

  it('reads Pyodide’s files and nothing else, writes nothing and starts nothing', async () => {
    const q = JSON.stringify;
    const answer = await ask({
      pyodide: `require('fs').readFileSync(${q(pyodidePath())}).length > 0`,
      file: `require('fs').readFileSync(${q(secret)}, 'utf8')`,
      server: `require('fs').readFileSync('/proc/' + process.ppid + '/environ', 'utf8')`,
      code: `require('fs').readFileSync(${q(path.resolve('package.json'))}, 'utf8')`,
      write: `require('fs').writeFileSync(${q(path.join(dir, 'made.txt'))}, 'x')`,
      beside: `require('fs').writeFileSync(${q(path.join(path.dirname(pyodidePath()), 'made.txt'))}, 'x')`,
      program: `require('child_process').spawnSync('ls').pid`,
      thread: `new (require('worker_threads').Worker)('1', { eval: true }).threadId`,
      code2: `new Function('return 1')()`
    });
    expect(answer).toEqual({
      pyodide: true, file: 'ERR_ACCESS_DENIED', server: 'ERR_ACCESS_DENIED', code: 'ERR_ACCESS_DENIED', write: 'ERR_ACCESS_DENIED',
      beside: 'ERR_ACCESS_DENIED', program: 'ERR_ACCESS_DENIED', thread: 'ERR_ACCESS_DENIED', code2: 'EvalError'
    });
  });
});
