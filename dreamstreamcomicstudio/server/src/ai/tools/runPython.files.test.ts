// @vitest-environment node
// What a script's results become: pictures, one files card, plain words for a failure. The runner is a stand-in here;
// runPython.test.ts makes real files with the real one.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatArtifact, FilesArtifact } from '../../../../apiTypes.js';
import type { ToolExecResult } from './types.js';

const runner = vi.hoisted(() => ({ runPython: vi.fn(), newPythonTurn: vi.fn(() => ({ kept: new Map(), runs: 0 })), endPythonTurn: vi.fn() }));
vi.mock('../../services/pyodideRunner.js', () => runner);
const { makeRunPythonTool, runPythonTool } = await import('./runPython.js');
const { dropReplaced } = await import('./replaced.js');

const bytes = (text: string) => new TextEncoder().encode(text);
const file = (name: string, mimeType: string, text = name, hash = text) => ({ name, mimeType, bytes: bytes(text), hash });
const csv = (name = 'sales.csv', text = 'day,units\nMon,3\n') => ({ ...file(name, 'text/csv', text), look: { kind: 'table', sheets: [{ columns: ['day', 'units'], rows: [['Mon', '3']], total: 1, width: 2 }] } });
const png = (name = 'chart.png', text = 'picture') => file(name, 'image/png', text);
const ran = (more: object = {}) => ({ ok: true, stdout: '', stderr: '', outputs: [], ...more });
const broke = (more: object = {}) => ({ ok: false, stdout: '', stderr: '', outputs: [], error: "KeyError: 'Close'", errorType: 'KeyError', summary: "KeyError: 'Close' (line 2)", ...more });

/** One turn, kept the way chat.ts keeps it. */
const turn = (tool = makeRunPythonTool({})) => {
  const keeps = { images: [] as object[], artifacts: [] as ChatArtifact[], artifactKeys: [] as string[], notices: [] as { tool: string; message: string }[] };
  let n = 0;
  return {
    keeps,
    tool,
    cards: () => keeps.artifacts.map((a) => a.data as FilesArtifact),
    run: async (result: object, args: Record<string, unknown> = {}): Promise<ToolExecResult> => {
      runner.runPython.mockResolvedValueOnce(result);
      const out = await tool.execute({ code: 'x', ...args });
      dropReplaced(keeps, 'run_python', out);
      keeps.images.push(...(out.images ?? []));
      for (const a of out.artifacts ?? []) {
        keeps.artifacts.push({ ...a, origin: { tool: 'run_python', args } });
        keeps.artifactKeys.push(`${(n += 1)}`);
      }
      if (out.notice) keeps.notices.push({ tool: 'run_python', ...out.notice });
      return out;
    }
  };
};
const names = (card?: FilesArtifact) => card?.files.map((f) => f.name);

beforeEach(() => runner.runPython.mockReset());

describe('files reach the person', () => {
  it('a saved file is on a card with its own bytes, name, size and a look inside', async () => {
    const t = turn();
    const out = await t.run(ran({ outputs: [csv()] }), { title: 'Spring sales' });
    const [card] = t.cards();
    expect(card.title).toBe('Spring sales');
    expect(card.files[0]).toMatchObject({ name: 'sales.csv', mimeType: 'text/csv', bytes: 16, look: { kind: 'table' } });
    expect(Buffer.from(card.files[0].dataUri.split(',')[1], 'base64').toString()).toBe('day,units\nMon,3\n');
    expect(out.content).toMatch(/sales\.csv \(16 bytes; 1 row, columns day, units\)/);
    expect(out.summary).toBe('Made sales.csv');
  });

  it('pictures alone are shown as pictures; beside another file they join its card', async () => {
    const t = turn();
    expect((await t.run(ran({ outputs: [png()] }))).images).toHaveLength(1);
    expect(t.cards()).toEqual([]);
    const both = await t.run(ran({ outputs: [csv(), png('units.png', 'other')] }));
    expect(both.images).toBeUndefined();
    expect(names(t.cards()[0])).toEqual(['sales.csv', 'units.png']);
  });

  it('a second script adds to the same card, and a new version of a file replaces the old one', async () => {
    const t = turn();
    await t.run(ran({ outputs: [csv()] }), { title: 'Spring sales' });
    await t.run(ran({ outputs: [csv('costs.csv'), csv('sales.csv', 'day,units\nTue,9\n')] }));
    expect(t.cards()).toHaveLength(1);
    expect(t.keeps.artifactKeys).toHaveLength(1);
    expect(t.cards()[0].title).toBe('Spring sales');
    expect(names(t.cards()[0])).toEqual(['costs.csv', 'sales.csv']);
    expect(Buffer.from(t.cards()[0].files[1].dataUri.split(',')[1], 'base64').toString()).toContain('Tue');
  });

  it('files of a script that failed are kept and marked, until a later script finishes', async () => {
    const t = turn();
    const out = await t.run(broke({ outputs: [csv(), png()] }));
    expect(t.cards()[0].files.every((f) => f.partial)).toBe(true);
    expect(out.content).toMatch(/possibly not complete/);
    await t.run(ran({ stdout: 'all good' }));
    expect(t.cards()).toHaveLength(1);
    expect(t.cards()[0].files.some((f) => f.partial)).toBe(false);
  });

  it('a picture of a failed script gives way to its next version; two finished ones are both kept', async () => {
    const t = turn();
    await t.run(broke({ outputs: [png('chart.png', 'half')] }));
    await t.run(ran({ outputs: [png('chart.png', 'whole')] }));
    expect(t.keeps.images).toMatchObject([{ title: 'chart.png' }]);
    await t.run(ran({ outputs: [png('chart.png', 'another')] }));
    expect(t.keeps.images).toMatchObject([{ title: 'chart.png' }, { title: 'chart (2).png' }]);
    await t.run(ran({ outputs: [png('chart.png', 'another')] }));
    expect(t.keeps.images).toHaveLength(2);
  });

  it('what does not fit in a chat is named to the person and to the model', async () => {
    const t = turn();
    const big = { name: 'all.zip', mimeType: 'application/zip', bytes: new Uint8Array(7 * 1024 * 1024) };
    const out = await t.run(ran({ outputs: [csv(), big], left: [{ name: 'raw.bin', bytes: 30_000_000, reason: 'large' }] }));
    expect(names(t.cards()[0])).toEqual(['sales.csv']);
    expect(t.cards()[0].left).toEqual([{ name: 'raw.bin', bytes: 30_000_000, reason: 'large' }, { name: 'all.zip', bytes: big.bytes.length, reason: 'large' }]);
    expect(out.content).toMatch(/not in the answer: raw\.bin \(30\.0 MB\), all\.zip \(7\.3 MB\)/);
    const alone = await turn().run(ran({ outputs: [big] }));
    expect(alone.artifacts).toBeUndefined();
    expect(alone.notice).toMatchObject({ level: 'warn', message: expect.stringContaining('all.zip is too large to keep in the chat') });
  });

  it('the shared tool keeps nothing between calls', async () => {
    const t = turn(runPythonTool);
    await t.run(ran({ outputs: [csv('one.csv')] }));
    const out = await t.run(ran({ outputs: [csv('two.csv')] }));
    expect(names(out.artifacts![0].data as FilesArtifact)).toEqual(['two.csv']);
    expect(runner.runPython.mock.calls[1][0].turn).toBeUndefined();
  });

  it('the end of a turn gives its interpreter back and forgets its files', async () => {
    const t = turn();
    await t.run(ran({ outputs: [csv('one.csv')] }));
    const mine = runner.runPython.mock.calls[0][0].turn;
    t.tool.release!();
    expect(runner.endPythonTurn).toHaveBeenCalledWith(mine);
    const out = await t.run(ran({ outputs: [csv('two.csv')] }));
    expect(names(out.artifacts![0].data as FilesArtifact)).toEqual(['two.csv']);
  });
});

describe('a failure', () => {
  it('is a failed step with the real error for the model and plain words for the person', async () => {
    const out = await turn().run(broke({ stdout: 'read 3 rows' }));
    expect(out).toMatchObject({ failed: true, printed: true, summary: "KeyError: 'Close' (line 2)", notice: { level: 'error' } });
    expect(out.content).toContain('read 3 rows');
    expect(out.content).toContain("KeyError: 'Close'");
    expect(out.notice!.message).not.toMatch(/KeyError|Python|stdout|line/);
    expect(out.retryable).toBeUndefined();
  });

  it('one line for all the tries, gone once a script works', async () => {
    const t = turn();
    await t.run(broke());
    await t.run(broke());
    expect(t.keeps.notices).toHaveLength(1);
    await t.run(ran({ stdout: '42' }));
    expect(t.keeps.notices).toEqual([]);
  });

  it.each([
    ['a package that is not here', { missing: { name: 'plotly', why: 'absent', instead: 'matplotlib or seaborn draw charts' } }, /no plotly here[\s\S]*matplotlib/],
    ['a site', { error: 'RuntimeError: TLS not supported in this environment' }, /no internet/],
    ['a file that is not there', { errorType: 'FileNotFoundError', files: ['/output/a.csv'] }, /files here are: \/output\/a\.csv/],
    ['a variable of the interpreter before', { errorType: 'NameError', restarted: true }, /started again/],
    ['a thread', { error: "RuntimeError: can't start new thread" }, /one plain loop/],
    ['the time limit', { timedOut: true, limitMs: 30_000 }, /do less/]
  ])('%s comes with what to do instead', async (_, more, hint) => {
    expect((await turn().run(broke(more))).content).toMatch(hint);
  });

  it('a download that dropped may be tried again, a package that does not exist may not', async () => {
    expect((await turn().run(broke({ missing: { name: 'scipy', why: 'download' } }))).retryable).toBe(true);
    expect((await turn().run(broke({ missing: { name: 'plotly', why: 'absent' } }))).retryable).toBeUndefined();
  });

  it('no script at all is a failed step too', async () => {
    expect(await makeRunPythonTool({}).execute({})).toMatchObject({ failed: true });
  });
});

describe('what the model reads', () => {
  it('long output keeps its start and its end', async () => {
    const out = await turn().run(ran({ stdout: `first\n${'x'.repeat(20_000)}\ntotal 42` }));
    expect(out.content).toMatch(/^first/);
    expect(out.content).toMatch(/characters left out[\s\S]*total 42/);
    expect(out.content.length).toBeLessThan(9_000);
  });

  it('the value of the last line when nothing was printed', async () => {
    expect(await turn().run(ran({ value: '42' }))).toMatchObject({ content: 'Value of the last line:\n42', summary: '42' });
  });

  it('attached files keep apart even with one name, and one that cannot be opened is said', async () => {
    const att = (name: string, text: string) => ({ name, mimeType: 'text/csv', dataUri: `data:text/csv;base64,${Buffer.from(text).toString('base64')}` });
    const tool = makeRunPythonTool({ attachments: [att('a.csv', '1'), att('a.csv', '2'), { name: 'plain.txt', mimeType: 'text/plain', dataUri: 'data:text/plain,hi%20there' }, { name: 'bad.bin', mimeType: '', dataUri: 'data:;base64,' }] });
    const out = await turn(tool).run(ran({ stdout: 'ok' }));
    const sent = runner.runPython.mock.calls[0][0].files as { name: string; bytes: Uint8Array }[];
    expect(sent.map((f) => [f.name, new TextDecoder().decode(f.bytes)])).toEqual([['a.csv', '1'], ['a (2).csv', '2'], ['plain.txt', 'hi there']]);
    expect(out.content).toMatch(/could not be opened here[^\n]*bad\.bin/);
  });
});

describe('the files of the chat', () => {
  const words = (name: string) => ({ name, label: 'PDF', state: 'read' as const, wordless: 0, pictured: [], fresh: true, connected: false, parts: [{ n: 1, label: 'Page 1', text: 'Rent is 900.' }], numbered: 'page' as const, cut: false });
  const given = () => (runner.runPython.mock.calls.at(-1)![0] as { files: { name: string; bytes: Uint8Array }[] }).files.map((f) => [f.name, new TextDecoder().decode(f.bytes)]);

  it('a script gets the file itself, and its words when the bytes stayed on the device', async () => {
    const t = turn(makeRunPythonTool({ attachments: [{ name: 'costs.csv', mimeType: 'text/csv', dataUri: `data:text/csv;base64,${Buffer.from('a,b').toString('base64')}` }], files: [words('costs.csv'), words('Lease.pdf')] }));
    await t.run(ran());
    expect(given()).toEqual([['costs.csv', 'a,b'], ['Lease.pdf.txt', expect.stringContaining('[Page 1]\nRent is 900.')]]);
  });
});
