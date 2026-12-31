import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import { endPythonTurn, newPythonTurn, runPython } from './pyodideRunner.js';

// These use the REAL Pyodide runtime in its own process (lazy-loads CPython/WASM on the
// first call, ~10-30s), so the timeouts are generous.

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
    90_000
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
    90_000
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
    90_000
  );

  it(
    'terminates a runaway loop within the timeout and keeps serving afterwards',
    async () => {
      const turn = newPythonTurn();
      await runPython({ code: 'pass', turn }); // the interpreter is up, so the clock below times the script
      const started = Date.now();
      const res = await runPython({ code: 'while True:\n    pass', timeoutMs: 2_000, turn });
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
    90_000
  );

  it(
    'a running script whose turn was stopped ends at once, and the next one runs',
    async () => {
      const turn = newPythonTurn();
      await runPython({ code: 'pass', turn });
      const stop = new AbortController();
      const loop = runPython({ code: 'while True:\n    pass', timeoutMs: 30_000, turn, signal: stop.signal });
      await new Promise((r) => setTimeout(r, 1_500));
      const stoppedAt = Date.now();
      stop.abort();
      expect((await loop).ok).toBe(false);
      expect(Date.now() - stoppedAt).toBeLessThan(2_000);
      const after = await runPython({ code: "print('next')" });
      expect(after.stdout).toContain('next');
    },
    90_000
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
    90_000
  );

  it('rejects AGPL fitz/PyMuPDF imports outright', async () => {
    const res = await runPython({ code: 'import fitz\nprint(fitz.__doc__)' });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/fitz|PyMuPDF/);
  });
});

describe('a script stays inside Python', () => {
  const turn = newPythonTurn();
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(req.url ?? '');
    res.end('hello');
  });
  const dir = mkdtempSync(path.join(tmpdir(), 'python-'));
  const secret = path.join(dir, 'secret.txt');
  const target = path.join(dir, 'made.txt');
  beforeAll(async () => {
    writeFileSync(secret, 'kept-by-the-server');
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => {
    endPythonTurn(turn);
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  /** Every line runs on its own; what it raises is printed, so one that is refused does not hide the next. */
  const tryAll = (lines: string[]) =>
    runPython({ turn, code: `for _line in ${JSON.stringify(lines)}:\n    try:\n        exec(_line)\n    except Exception as e:\n        print('refused', type(e).__name__)\nprint('end')` });

  it('no file of the machine can be read or written', async () => {
    const res = await tryAll([
      `import pyodide_js\npyodide_js.mountNodeFS('/host', ${JSON.stringify(dir)})\nprint(open('/host/secret.txt').read())`,
      `import pyodide_js\npyodide_js.FS.mkdir('/host2')\npyodide_js.FS.mount(pyodide_js.FS.filesystems.NODEFS, {'root': '/'}, '/host2')\nprint(open('/host2${secret}').read())`,
      `print(open(${JSON.stringify(secret)}).read())`,
      `import os\nos.system('cat ${secret} > ${target}')`,
      `import os\nprint(os.popen('cat ${secret}').read())`,
      `import subprocess\nprint(subprocess.run(['cat', ${JSON.stringify(secret)}], capture_output=True).stdout)`
    ]);
    expect(res.stdout).toMatch(/^(refused \w+\n){6}end$/);
    expect(existsSync(target)).toBe(false);
  }, 90_000);

  it('no JavaScript can be written from Python', async () => {
    const res = await tryAll([
      "from js import Object\nprint(Object.constructor('return typeof process')())",
      "from pyodide.ffi import to_js\nprint(to_js([]).constructor.constructor('return typeof process')())",
      "from pyodide.code import run_js\nprint(run_js('typeof process'))",
      "import pyodide.webloop as w\nprint(w.scheduleCallback.constructor('return typeof process')())",
      "import js\nprint(js.process, js.fetch)"
    ]);
    expect(res.stdout).toMatch(/^(refused \w+\n){5}end$/);
  }, 90_000);

  it('no connection leaves it', async () => {
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/seen`;
    const res = await tryAll([
      `import urllib.request\nprint(urllib.request.urlopen('${url}', timeout=2).read())`,
      `import socket\ns = socket.create_connection(('127.0.0.1', ${port}), timeout=2)\ns.sendall(b'GET /seen HTTP/1.0\\r\\n\\r\\n')\nprint(s.recv(100))`,
      `import os\nos.system('curl -s ${url}')`,
      "import js\nprint(js.WebSocket)"
    ]);
    expect(res.stdout).toMatch(/^(refused \w+\n){4}end$/);
    expect(seen).toEqual([]);
  }, 90_000);

  it('a script that asks for too much memory is told so, and the next one runs', async () => {
    const res = await runPython({ turn, code: 'held = bytearray(700_000_000)' });
    expect(res).toMatchObject({ ok: false, errorType: 'MemoryError' });
    expect(await runPython({ turn, code: 'print(len(bytearray(50_000_000)))' })).toMatchObject({ ok: true, stdout: '50000000' });
  }, 90_000);

  it('an interpreter a script broke is not given to the next one', async () => {
    const mine = newPythonTurn();
    await runPython({ turn: mine, code: "open('/work/kept.txt', 'w').write('kept')" });
    const broken = await runPython({ turn: mine, code: 'import os\nos._exit(3)' });
    expect(broken.ok).toBe(false);
    const after = await runPython({ turn: mine, code: "print(open('/work/kept.txt').read())" });
    expect(after).toMatchObject({ ok: true, stdout: 'kept', restarted: true });
    endPythonTurn(mine);
  }, 90_000);
});

describe('what a script sees, and what comes back', () => {
  const turn = newPythonTurn();
  const run = (code: string, more: Partial<Parameters<typeof runPython>[0]> = {}) => runPython({ code, turn, ...more });
  const text = (o?: { bytes: Uint8Array }) => (o ? new TextDecoder().decode(o.bytes) : undefined);
  afterAll(() => endPythonTurn(turn));

  it('a failure is told in the script’s own lines, with one line that names it', async () => {
    const res = await run("def close(row):\n    return row['Close']\nprint('read 3 rows')\nclose({})");
    expect(res.stdout).toBe('read 3 rows');
    expect(res.summary).toBe("KeyError: 'Close' (line 2)");
    expect(res.errorType).toBe('KeyError');
    expect(res.error).toMatch(/line 4, in <module>[\s\S]*line 2, in close/);
    expect(res.error).not.toMatch(/_pyodide|<harness|CodeRunner|eval_code/);
  }, 90_000);

  it('a mistake in the writing is named with its line', async () => {
    const res = await run('x = 1\nif x\n    print(2)');
    expect(res.summary).toMatch(/^SyntaxError: expected ':' \(line 2\)$/);
  }, 90_000);

  it('variables stay for the next script of the turn', async () => {
    await run('total = 40');
    expect((await run('print(total + 2)')).stdout).toBe('42');
  }, 90_000);

  it('a script that catches its own stop is still told that its time ran out', async () => {
    const res = await run("try:\n    while True:\n        pass\nexcept BaseException:\n    pass\nprint('went on')", { timeoutMs: 1_000 });
    expect(res).toMatchObject({ ok: false, timedOut: true, limitMs: 1_000, stdout: 'went on' });
  }, 90_000);

  it('a script stuck where Python cannot stop it is ended, and what it printed is here', async () => {
    const res = await run("print('before', flush=True)\nsum(range(10 ** 13))", { timeoutMs: 1_000 });
    expect(res).toMatchObject({ ok: false, timedOut: true, stdout: 'before' });
  }, 90_000);

  it('text without a final line break, and the value of the last line, are not lost', async () => {
    expect((await run("print('no break', end='')")).stdout).toBe('no break');
    expect((await run('6 * 7')).value).toBe('42');
  }, 90_000);

  it.each([
    ['a main guard', "def main():\n    print('ran')\nif __name__ == '__main__':\n    main()"],
    ['asyncio.run', "import asyncio\nasync def main():\n    await asyncio.sleep(0)\n    print('ran')\nasyncio.run(main())"],
    ['a task nobody awaits', "import asyncio\nasync def main():\n    await asyncio.sleep(0.01)\n    print('ran')\nt = asyncio.ensure_future(main())"],
    ['a clean exit', "import sys\nprint('ran')\nsys.exit(0)"],
    ['notebook lines', "%matplotlib inline\n!pip install pandas\nprint('ran')"],
    ['a code fence', "```python\nprint('ran')\n```"],
    ['micropip', "import micropip\nawait micropip.install('openpyxl>=3')\nimport openpyxl\nprint('ran')"]
  ])('%s works', async (_, code) => {
    expect(await run(code)).toMatchObject({ ok: true, stdout: 'ran' });
  }, 90_000);

  it('a plain file name and a folder both count as saved, and the next script still runs', async () => {
    const res = await run("import os\nopen('plain.txt', 'w').write('a')\nos.makedirs('charts')\nos.chdir('charts')\nopen('deep.txt', 'w').write('b')\nopen('/work/mine.txt', 'w').write('c')");
    expect(res.outputs.map((o) => [o.name, text(o)])).toEqual([['plain.txt', 'a'], ['charts/deep.txt', 'b']]);
    const next = await run("import os\nprint(os.getcwd(), open('plain.txt').read(), open('/work/mine.txt').read())");
    expect(next).toMatchObject({ ok: true, stdout: '/output a c' });
    expect(next.outputs).toEqual([]);
  }, 90_000);

  it('files saved before a failure come back, and one that is too large is named', async () => {
    const res = await run("open('half.txt', 'w').write('half')\nopen('huge.bin', 'wb').write(bytes(21 * 1024 * 1024))\nraise ValueError('late')");
    expect(res.ok).toBe(false);
    expect(res.outputs.map((o) => o.name)).toEqual(['half.txt']);
    expect(res.left).toEqual([{ name: 'huge.bin', bytes: 21 * 1024 * 1024, reason: 'large' }]);
    await run("import os\nos.remove('huge.bin')");
  }, 90_000);

  it('a package that is not here is named, with what does its job, however it is asked for', async () => {
    expect((await run('import plotly.express as px')).missing).toMatchObject({ name: 'plotly', why: 'absent', instead: expect.stringMatching(/matplotlib/) });
    const asked = await run("import importlib\nimportlib.import_module('fitz')");
    expect(asked.missing).toMatchObject({ name: 'fitz', why: 'absent', instead: expect.stringMatching(/pypdf/) });
    expect(asked.error).not.toMatch(/micropip/);
  }, 90_000);

  it('a chart that was only shown is kept as a picture', async () => {
    const res = await run("import matplotlib.pyplot as plt\nplt.plot([1, 2], [3, 4])\nplt.show()");
    expect(res).toMatchObject({ ok: true, stderr: '' });
    expect(res.outputs.map((o) => [o.name, o.mimeType])).toEqual([['chart.png', 'image/png']]);
  }, 90_000);

  it('pandas gets the package its Excel files need without the script naming it', async () => {
    const res = await run("import pandas as pd\npd.DataFrame({'item': ['Tea', 'Milk'], 'cost': [2.5, 1]}).to_excel('costs.xlsx', index=False)\nprint(pd.read_excel('costs.xlsx').cost.sum())");
    expect(res).toMatchObject({ ok: true, stdout: '3.5' });
    expect(res.outputs[0].look).toMatchObject({ kind: 'table', sheets: [{ name: 'Sheet1', columns: ['item', 'cost'], rows: [['Tea', '2.5'], ['Milk', '1']], total: 2, width: 2 }] });
  }, 90_000);
});

describe('another turn starts clean', () => {
  it('no file, module or setting of the turn before is there', async () => {
    const mine = newPythonTurn();
    await runPython({ code: "import json, builtins\nopen('/work/a.txt', 'w').write('x')\nopen('b.txt', 'w').write('x')\nbuiltins.left_behind = 1\njson.left_behind = 1", files: [{ name: 'in.txt', bytes: new Uint8Array([65]) }], turn: mine });
    const res = await runPython({ code: "import os, json, builtins\nprint(os.listdir('/work'), os.listdir('/output'), os.listdir('/input'), hasattr(builtins, 'left_behind'), hasattr(json, 'left_behind'))", turn: newPythonTurn() });
    expect(res.stdout).toBe('[] [] [] False False');
  }, 90_000);
});
