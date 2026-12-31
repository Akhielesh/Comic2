// @vitest-environment node
// What run_python says when its script never got a turn, and that a stopped turn reaches the runner.
import { beforeEach, expect, it, vi } from 'vitest';

const runner = vi.hoisted(() => ({ runPython: vi.fn() }));
vi.mock('../../services/pyodideRunner.js', () => runner);
const { makeRunPythonTool } = await import('./runPython.js');

beforeEach(() => runner.runPython.mockReset());

const ends = (more: Record<string, unknown>) => runner.runPython.mockResolvedValue({ ok: !more.error, stdout: '', stderr: '', outputs: [], ...more });

it('says whose script it is: the signed-in person, and without a sign-in this one request', async () => {
  ends({ stdout: '1' });
  const ownersOf = async (...tools: ReturnType<typeof makeRunPythonTool>[]) => {
    for (const tool of tools) await tool.execute({ code: 'print(1)' });
    return runner.runPython.mock.calls.splice(0).map(([asked]) => asked.owner);
  };
  expect(await ownersOf(makeRunPythonTool({ userId: 'ada' }), makeRunPythonTool({ userId: 'ada' }))).toEqual(['ada', 'ada']);

  const one = makeRunPythonTool({});
  const [first, second, other] = await ownersOf(one, one, makeRunPythonTool({}));
  expect(first).toBeTypeOf('symbol');
  expect(second).toBe(first);
  expect(other).not.toBe(first);
});

it.each([
  ['MemoryError', /smaller parts/],
  ['OSError: [Errno 51] No space left on device', /Write less/],
  ['RuntimeError: WebAssembly stack switching not supported in this JavaScript runtime', /Write await main\(\) at the top level/]
])('after %s the model is told how to try again', async (error, advice) => {
  ends({ error });
  const out = await makeRunPythonTool().execute({ code: 'x' });
  expect(out.content).toContain(`Python error:\n${error}`);
  expect(out.content).toMatch(advice);
  ends({ error: 'ValueError: boom' });
  expect((await makeRunPythonTool().execute({ code: 'x' })).content).not.toMatch(advice);
});

it('a script that stopped halfway did not work, whatever it had made by then', async () => {
  const error = 'Traceback (most recent call last):\n  File "<exec>", line 3, in <module>\nKeyError: \'Feb\'';
  const sales = { name: 'sales.csv', mimeType: 'text/csv', bytes: new TextEncoder().encode('Jan,3') };
  ends({ error: `${error}\n`, stdout: 'Jan 3', stderr: `one row skipped\n${error}`, outputs: [sales] });
  const out = await makeRunPythonTool().execute({ code: 'x' });
  // The start of the text is the step's summary, by which the chat tells a step that did not work.
  expect(out.content.startsWith('Python error:\n')).toBe(true);
  expect(out.notice).toEqual({ level: 'error', message: 'The script stopped on an error before it was done, so what it made may not be complete.' });
  expect(out.artifacts).toHaveLength(1);
  expect(out.content).toMatch(/one row skipped[^]*Jan 3[^]*Download button: sales\.csv/);
  expect(out.content.split('Traceback')).toHaveLength(2);
});

it('a script that only wrote to stderr is not said to have printed nothing', async () => {
  ends({ stderr: 'INFO:root:total 42' });
  expect((await makeRunPythonTool().execute({ code: 'x' })).content).toBe('INFO:root:total 42');
  ends({ stdout: '42', stderr: 'FutureWarning: soon gone' });
  expect((await makeRunPythonTool().execute({ code: 'x' })).content).toBe('42');
});

it('a script that never got its turn is said to be not run, and the turn’s stop is passed on', async () => {
  runner.runPython.mockResolvedValue({ ok: false, stdout: '', stderr: '', outputs: [], error: 'busy', busy: true });
  const stop = new AbortController();
  const out = await makeRunPythonTool().execute({ code: 'print(1)' }, stop.signal);
  expect(runner.runPython.mock.calls[0][0].signal).toBe(stop.signal);
  expect(out.content).toMatch(/was not run/);
  expect(out.notice).toEqual({ level: 'warn', message: 'Python is busy, so the script was not run. Try again in a minute.' });
});
