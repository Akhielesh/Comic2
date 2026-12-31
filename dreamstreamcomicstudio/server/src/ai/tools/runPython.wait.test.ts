// @vitest-environment node
// What run_python says when its script never got a turn, and that a stopped turn reaches the runner.
import { expect, it, vi } from 'vitest';

const runner = vi.hoisted(() => ({ runPython: vi.fn(), newPythonTurn: () => ({ kept: new Map(), runs: 0 }), endPythonTurn: vi.fn() }));
vi.mock('../../services/pyodideRunner.js', () => runner);
const { makeRunPythonTool } = await import('./runPython.js');

it('a script that never got its turn is said to be not run, and the turn’s stop is passed on', async () => {
  runner.runPython.mockResolvedValue({ ok: false, stdout: '', stderr: '', outputs: [], error: 'busy', busy: true });
  const stop = new AbortController();
  const out = await makeRunPythonTool().execute({ code: 'print(1)' }, stop.signal);
  expect(runner.runPython.mock.calls[0][0].signal).toBe(stop.signal);
  expect(out.content).toMatch(/was not run/);
  // It counts as a step that failed, and the same call may be made once more.
  expect(out).toMatchObject({ failed: true, retryable: true });
  expect(out.notice).toEqual({ level: 'warn', message: 'Python is busy, so the script was not run. Try again in a minute.' });
});
