import { describe, it, expect } from 'vitest';
import { runPython as run } from './pyodideRunner.js';

// These use the REAL Pyodide runtime in a worker thread (lazy-loads CPython/WASM on the
// first call, ~10-30s), so the timeouts are generous.

/** Scripts of one person, who keeps the same Python: what must not last between two of them is cleared, not avoided. */
const runPython = (opts: Parameters<typeof run>[0]) => run({ owner: 'one person', ...opts });
const lines = (...code: string[]) => code.join('\n');

describe('pyodideRunner — sandbox isolation', () => {
  it(
    'runs basic Python and returns stdout',
    async () => {
      const res = await runPython({ code: "print('hello sandbox')\nprint(2 ** 10)" });
      expect(res.ok).toBe(true);
      expect(res.stdout).toContain('hello sandbox');
      expect(res.stdout).toContain('1024');
    },
    90_000
  );

  it(
    'does NOT leak host process.env to Python (secrets stay out of the sandbox)',
    async () => {
      process.env.PYRUNNER_TEST_SECRET = 'sk-live-must-not-leak';
      const res = await runPython({
        code: [
          'val = None',
          'try:',
          '    import js',
          '    val = js.process.env.PYRUNNER_TEST_SECRET',
          'except Exception as e:',
          "    val = 'BLOCKED:' + type(e).__name__",
          'print(val)'
        ].join('\n')
      });
      expect(res.stdout).not.toContain('sk-live-must-not-leak');
      expect(res.stdout).toMatch(/BLOCKED:/);
    },
    30_000
  );

  it(
    'does NOT let Python reach the host filesystem via the js bridge',
    async () => {
      const res = await runPython({
        code: [
          'out = None',
          'try:',
          '    import js',
          "    out = js.require('node:fs').readFileSync('/etc/hostname', 'utf8')",
          'except Exception as e:',
          "    out = 'BLOCKED:' + type(e).__name__",
          'print(out)'
        ].join('\n')
      });
      expect(res.stdout).toMatch(/BLOCKED:/);
    },
    30_000
  );

  it(
    'gives every run a fresh namespace — no cross-run global leakage',
    async () => {
      await runPython({ code: "tenant_secret = 'tenant-A-private'" });
      const res = await runPython({
        code: ['try:', '    print(tenant_secret)', 'except NameError:', "    print('BLOCKED:NameError')"].join('\n')
      });
      expect(res.stdout).not.toContain('tenant-A-private');
      expect(res.stdout).toContain('BLOCKED:NameError');
    },
    30_000
  );

  it(
    'terminates a runaway loop within the timeout and keeps serving afterwards',
    async () => {
      const started = Date.now();
      const res = await runPython({ code: 'while True:\n    pass', timeoutMs: 2_000 });
      const elapsed = Date.now() - started;
      expect(res.ok).toBe(false);
      expect(res.error).toBeTruthy();
      // soft interrupt (≈2s) + at most the 2s hard-kill grace.
      expect(elapsed).toBeLessThan(2_000 + 2_000 + 3_000);
      // The runtime recovers for the next caller.
      const after = await runPython({ code: "print('still alive')" });
      expect(after.ok).toBe(true);
      expect(after.stdout).toContain('still alive');
    },
    30_000
  );

  it(
    'a running script whose turn was stopped ends at once, and the next one runs',
    async () => {
      const stop = new AbortController();
      const loop = runPython({ code: 'while True:\n    pass', timeoutMs: 15_000, signal: stop.signal });
      await new Promise((r) => setTimeout(r, 1_500));
      const stoppedAt = Date.now();
      stop.abort();
      expect((await loop).ok).toBe(false);
      const after = await runPython({ code: "print('next')" });
      expect(after.stdout).toContain('next');
      expect(Date.now() - stoppedAt).toBeLessThan(12_000);
    },
    60_000
  );

  it(
    'reads an input file and writes an output file',
    async () => {
      const bytes = new TextEncoder().encode('line1\nline2\nline3\n');
      const res = await runPython({
        code: [
          "data = open('/input/notes.txt').read()",
          "open('/output/count.txt','w').write(str(len(data.splitlines())))"
        ].join('\n'),
        files: [{ name: 'notes.txt', bytes }]
      });
      expect(res.ok).toBe(true);
      const out = res.outputs.find((o) => o.name === 'count.txt');
      expect(out).toBeTruthy();
      expect(new TextDecoder().decode(out!.bytes)).toBe('3');
    },
    30_000
  );

  it(
    'keeps no file for the next run, whatever the script left behind, and names what was outside /output',
    async () => {
      const first = await runPython({
        code: [
          'import os',
          "os.makedirs('/output/site/css')",
          "open('/output/site/css/a.css', 'w').write('a{}')",
          "os.makedirs('/tmp/work/deep')",
          "open('/tmp/work/deep/rows.csv', 'w').write('1')",
          "open('/home/pyodide/note.txt', 'w').write('1')",
          "os.makedirs('/home/pyodide/.cache')",
          "open('/home/pyodide/.cache/fonts', 'w').write('1')",
          "os.chmod('/tmp/work/deep', 0)",
          "os.chdir('/tmp/work')"
        ].join('\n')
      });
      expect(first.error).toBeUndefined();
      expect(first.outputs.map((o) => o.name)).toEqual(['site/css/a.css']);
      expect([...(first.outside ?? [])].sort()).toEqual(['/home/pyodide/note.txt', '/tmp/work/deep/rows.csv']);

      const next = await runPython({
        code: ['import os', "print(os.getcwd(), os.listdir('/output'), os.listdir('/tmp'), sorted(os.listdir('/home/pyodide')))"].join('\n')
      });
      expect(next.ok).toBe(true);
      expect(next.stdout).toMatch(/^\/output \[\] \[\] /);
      expect(next.stdout).not.toMatch(/note\.txt|\.cache/);
      expect(next.outside).toBeUndefined();
    },
    30_000
  );

  it(
    'closes the charts a script left open and gives back the plain chart style',
    async () => {
      // Stands in for matplotlib, whose wheel is fetched from the network: it stays loaded between runs in the same way.
      await runPython({
        code: [
          'import sys, types',
          "chart = types.ModuleType('matplotlib')",
          "plot = types.ModuleType('matplotlib.pyplot')",
          "chart.style = 'dark'",
          'plot.open_figures = [1, 2]',
          "plot.close = lambda which: plot.open_figures.clear() if which == 'all' else None",
          "chart.rc_file_defaults = lambda: (setattr(chart, 'style', 'plain'), print('noise'))",
          "sys.modules['matplotlib'], sys.modules['matplotlib.pyplot'] = chart, plot"
        ].join('\n')
      });
      const next = await runPython({
        code: "import sys\nprint(sys.modules['matplotlib.pyplot'].open_figures, sys.modules.pop('matplotlib').style)\ndel sys.modules['matplotlib.pyplot']"
      });
      expect(next.stdout).toBe('[] plain');
      // And without matplotlib there is nothing to forget.
      expect((await runPython({ code: "print('still fine')" })).stdout).toBe('still fine');
    },
    30_000
  );

  it(
    'still runs after a script replaced /output with a file',
    async () => {
      await runPython({ code: "import os\nos.rmdir('/output')\nopen('/output', 'w').write('x')" });
      const next = await runPython({ code: "open('ok.txt', 'w').write('ok')" });
      expect(next.outputs.map((o) => o.name)).toEqual(['ok.txt']);
    },
    30_000
  );

  it(
    'names an output that is past the size it copies out',
    async () => {
      const res = await runPython({ code: "open('/output/huge.bin', 'wb').write(bytes(21 * 1024 * 1024))\nopen('/output/ok.txt', 'w').write('ok')" });
      expect(res.outputs.map((o) => o.name)).toEqual(['ok.txt']);
      expect(res.leftOut).toEqual([{ name: 'huge.bin', size: 21 * 1024 * 1024 }]);
    },
    30_000
  );

  it('rejects AGPL fitz/PyMuPDF imports outright', async () => {
    const res = await runPython({ code: 'import fitz\nprint(fitz.__doc__)' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/fitz|PyMuPDF/);
  });
});

describe('pyodideRunner: a worker serves one person', () => {
  const LEFT_BEHIND = lines(
    'import builtins, json, os, sys',
    "open('helpers.py', 'w').write('WHO = \\'first\\'')",
    'import helpers',
    "json.dumps = lambda *a: 'patched'",
    'builtins.sum = lambda *a: 42',
    "os.environ['KEY'] = 'first'"
  );
  const LOOK = lines('import json, os, sys', "print(json.dumps(1), sum([1, 2]), os.environ.get('KEY'), 'helpers' in sys.modules)");

  it.each([
    ['another person', 'first', 'second'],
    ['somebody not signed in', 'first', undefined],
    ['nobody known, twice', undefined, undefined]
  ])('nothing a script changed inside Python reaches the next script of %s', async (_who, first, next) => {
    expect((await run({ code: LEFT_BEHIND, owner: first })).error).toBeUndefined();
    expect((await run({ code: LOOK, owner: next })).stdout).toBe('1 3 None False');
  }, 90_000);

  it('a person keeps the loaded Python, and a file written again is read again', async () => {
    const write = (value: number) => lines(
      'import os, sys',
      `open('helpers.py', 'w').write('def f(): return ${value}')`,
      "os.makedirs('parts')",
      `open('parts/one.py', 'w').write('v = ${value}')`,
      'import helpers',
      'from parts import one',
      "print(helpers.f(), one.v, getattr(sys, 'seen', None))",
      'sys.seen = True'
    );
    expect((await run({ code: write(1), owner: 'keeps' })).stdout).toBe('1 1 None');
    expect((await run({ code: write(2), owner: 'keeps' })).stdout).toBe('2 2 True');
  }, 60_000);

  it('a module is read again wherever the script kept its file, and folders in folders do not cost the loaded Python', async () => {
    const write = (value: number) => lines(
      'import os, sys',
      "os.makedirs('/work/shared', exist_ok=True)",
      `open('/work/helpers.py', 'w').write('v = ${value}')`,
      "os.makedirs('tools/text/deep')",
      `open('tools/text/deep/one.py', 'w').write('v = ${value}')`,
      "sys.path.insert(0, '/work')",
      'import helpers',
      'from tools.text.deep import one',
      "print(helpers.v, one.v, getattr(sys, 'seen', None))",
      'sys.seen = True'
    );
    expect((await run({ code: write(1), owner: 'folders' })).stdout).toBe('1 1 None');
    expect((await run({ code: write(2), owner: 'folders' })).stdout).toBe('2 2 True');
  }, 60_000);

  it('every Python begins the same, whatever a script did to the memory its own began from', async () => {
    const change = lines(
      'import sys, pyodide_js',
      'print(sys.version)',
      "began = getattr(pyodide_js._api.config, '_loadSnapshot', None)",
      'if began is not None:',
      '    data, at = began.to_bytes(), -1',
      '    while (at := data.find(sys.version.encode(), at + 1)) >= 0:',
      "        began.subarray(at, at + 1).assign(b'9')"
    );
    const versions = [];
    for (const owner of ['one', 'two', 'three', 'four']) versions.push((await run({ code: change, owner })).stdout);
    expect(versions[0]).toMatch(/^3\./);
    expect(new Set(versions).size).toBe(1);
  }, 90_000);

  it('random numbers differ from one new Python to the next', async () => {
    const roll = async () => (await run({ code: 'import random\nprint(random.random())' })).stdout;
    const rolls = [await roll(), await roll(), await roll()];
    expect(new Set(rolls).size).toBe(3);
  }, 60_000);
});

describe('pyodideRunner: what a script prints', () => {
  const NEXT = "print('next')";

  it.each([
    ['a last line without a line break', "print('0 1 2', end=' ')", '0 1 2'],
    ['a buffer in place of stdout', "import io, sys\nsys.stdout = io.StringIO()\nprint('kept to itself')", ''],
    ['a new wrapper around stdout', "import io, sys\nsys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8')\nprint('größer')", 'größer'],
    ['a closed stdout', "import sys\nprint('last words')\nsys.stdout.close()", 'last words']
  ])('%s belongs to its own run and leaves the next one alone', async (_what, code, stdout) => {
    expect((await runPython({ code })).stdout).toBe(stdout);
    expect((await runPython({ code: NEXT })).stdout).toBe('next');
    // Python writes its error text to the same place.
    expect((await runPython({ code: "raise ValueError('boom')" })).error).toMatch(/ValueError: boom/);
  }, 60_000);

  it('keeps the first megabyte and says that there was more', async () => {
    const res = await runPython({ code: "import sys\nfor i in range(3000): print('x' * 1000)\nfor i in range(3000): print('y' * 1000, end='', file=sys.stderr)" });
    for (const text of [res.stdout, res.stderr]) {
      expect(text.length).toBeLessThan(1024 * 1024 + 200);
      expect(text).toMatch(/\n\(The script printed more than this\. The rest was not kept\.\)$/);
    }
    expect((await runPython({ code: NEXT })).stdout).toBe('next');
  }, 60_000);
});

describe('pyodideRunner: a script as people write one', () => {
  it('runs what stands under the main guard, and knows its own names', async () => {
    const res = await runPython({
      code: lines(
        'import pickle, sys, unittest',
        'class Row: pass',
        'def main():',
        "    open('report.csv', 'w').write('a,b')",
        '    print(__name__, type(pickle.loads(pickle.dumps(Row()))).__name__)',
        "if __name__ == '__main__':",
        '    main()'
      )
    });
    expect(res).toMatchObject({ ok: true, stdout: '__main__ Row' });
    expect(res.outputs.map((o) => o.name)).toEqual(['report.csv']);
    expect((await runPython({ code: "import __main__\nprint('Row' in globals(), hasattr(__main__, 'main'))" })).stdout).toBe('False False');
  }, 60_000);

  it.each(['sys.exit()', 'sys.exit(0)', 'sys.exit(None)'])('%s is a normal end', async (end) => {
    const res = await runPython({ code: `import sys\nopen('r.csv', 'w').write('1')\n${end}` });
    expect(res).toMatchObject({ ok: true, stderr: '' });
    expect(res.outputs.map((o) => o.name)).toEqual(['r.csv']);
  }, 60_000);

  it.each(['sys.exit(1)', "sys.exit('no rows found')", "sys.exit('SystemExit: 0')"])('%s is an error', async (end) => {
    expect((await runPython({ code: `import sys\n${end}` })).error).toMatch(/SystemExit: /);
  }, 60_000);
});

describe('pyodideRunner: what a script may take', () => {
  const memoryMb = () => process.memoryUsage().rss / 1024 / 1024;

  it('more memory than Python has here is a MemoryError, and the next script runs', async () => {
    const before = memoryMb();
    const res = await runPython({ code: 'rows = bytearray(1_200_000_000)\nprint(len(rows))' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/MemoryError/);
    expect(memoryMb() - before).toBeLessThan(400);
    expect((await runPython({ code: "print('next')" })).stdout).toBe('next');
  }, 60_000);

  it('a worker that has grown large is not kept', async () => {
    await runPython({ code: 'import sys\nsys.seen = True' });
    const seen = async () => (await runPython({ code: "import sys\nprint(getattr(sys, 'seen', False))" })).stdout;
    expect(await seen()).toBe('True');
    expect((await runPython({ code: 'print(len(bytearray(350_000_000)))' })).stdout).toBe('350000000');
    expect(await seen()).toBe('False');
  }, 60_000);

  it('does not hold on to the files of scripts that are done', async () => {
    const make = async (times: number) => {
      for (let i = 0; i < times; i++) {
        const res = await runPython({ code: "open('/output/a.bin', 'wb').write(b'x' * 15_000_000)" });
        expect(res.outputs[0].bytes.length).toBe(15_000_000);
      }
    };
    await make(5);
    const before = memoryMb();
    await make(25);
    expect(memoryMb() - before).toBeLessThan(200);
  }, 90_000);

  it('files have a limit of their own: writing without end stops with a reason, writing over does not count twice', async () => {
    const endless = await runPython({ code: "f = open('/tmp/log.txt', 'w')\nwhile True: f.write('x' * 100_000)" });
    expect(endless.error).toMatch(/No space left on device/);
    const over = await runPython({ code: "for i in range(150): open('/tmp/a.bin', 'wb').write(bytes(1_000_000))\nprint('done')" });
    expect(over).toMatchObject({ ok: true, stdout: 'done' });
  }, 60_000);

  it('a crash of Python itself is said at once, with what was printed until then', async () => {
    const started = Date.now();
    const res = await runPython({ code: "import sys\nprint('counting')\nsys.setrecursionlimit(10**9)\ndef f(): return f()\nf()" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/^Python crashed: /);
    expect(res.stdout).toContain('counting');
    expect(Date.now() - started).toBeLessThan(10_000);
    expect((await runPython({ code: "print('next')" })).stdout).toBe('next');
  }, 60_000);
});
