import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import type { MadeFilesArtifact } from '../../../../apiTypes.js';
import { MADE_FILE_MAX_BYTES, MADE_FILES_MAX_CHARS, makeRunPythonTool } from './runPython.js';
import type { ToolContext, ToolExecResult } from './types.js';

// These use the REAL Pyodide runtime, which lazy-loads CPython/WASM (and fetches the
// Pillow wheel on first use) — that takes ~10-30s, so the timeouts below are generous.

const pngAttachmentCtx = async (name = 'in.png'): Promise<ToolContext> => {
  const buf = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 30, b: 30 } } })
    .png()
    .toBuffer();
  return { attachments: [{ name, mimeType: 'image/png', dataUri: `data:image/png;base64,${buf.toString('base64')}` }] };
};

const decode = (dataUri: string): Buffer => Buffer.from(dataUri.split(',')[1], 'base64');

describe('run_python tool', () => {
  it(
    'reads an attached PNG and writes a real JPEG to /output',
    async () => {
      const ctx = await pngAttachmentCtx();
      const res = await makeRunPythonTool(ctx).execute({
        code: "from PIL import Image; Image.open('/input/in.png').save('/output/out.jpg')"
      });
      expect(res.images?.[0].url).toMatch(/^data:image\/jpeg;base64,/);
      const meta = await sharp(decode(res.images![0].url)).metadata();
      expect(meta.format).toBe('jpeg');
    },
    60000
  );

  it(
    'returns stdout from print()',
    async () => {
      const res = await makeRunPythonTool().execute({ code: "print('hello world')" });
      expect(res.content).toContain('hello world');
    },
    60000
  );

  it(
    'surfaces a Python error with an error notice',
    async () => {
      const res = await makeRunPythonTool().execute({ code: "raise ValueError('boom')" });
      expect(res.notice?.level).toBe('error');
      expect(res.content).toMatch(/boom|ValueError/);
    },
    60000
  );
});

const PAGE_RULE = 'written straight into the answer as one ```html block';
const madeBy = (res: ToolExecResult): MadeFilesArtifact | undefined => {
  const cards = (res.artifacts ?? []).filter((a) => a.type === 'made_files');
  expect(cards.length).toBeLessThan(2);
  return cards[0]?.data as MadeFilesArtifact | undefined;
};
const run = (...code: string[]) => makeRunPythonTool().execute({ code: code.join('\n') });

// Standard library only, so nothing has to be fetched.
describe('run_python: files for the person', () => {
  it('returns a CSV with its bytes, and tells the model it is on a Download button and not a link', async () => {
    const res = await run("open('/output/report.csv', 'w').write('city,rain\\nLisbon,3\\n')");
    const card = madeBy(res)!;
    expect(card.title).toBe('report.csv');
    expect(card.files).toEqual([{ name: 'report.csv', mimeType: 'text/csv', size: 19, dataUrl: expect.stringMatching(/^data:text\/csv;base64,/) }]);
    expect(decode(card.files[0].dataUrl!).toString('utf8')).toBe('city,rain\nLisbon,3\n');
    expect(res.content).toContain('each with a Download button: report.csv (19 B)');
    expect(res.content).toMatch(/Do not write a link or a path such as \/output\/report\.csv/);
    expect(res.content).toContain('Lisbon,3'); // a small table is still echoed for the model
    expect(res.content).not.toContain(PAGE_RULE);
    expect(res.images).toBeUndefined();
  }, 60000);

  it('gives the file of a script written like a program, whose exit is not an error', async () => {
    const res = await run(
      'import sys',
      'def main():',
      "    open('/output/report.csv', 'w').write('a,b')",
      "if __name__ == '__main__':",
      '    main()',
      '    sys.exit(0)'
    );
    expect(madeBy(res)!.files.map((f) => f.name)).toEqual(['report.csv']);
    expect(res.notice).toBeUndefined();
    expect(res.content).not.toContain('Python error');
  }, 60000);

  it('keeps the type of a ZIP and a PDF, a file in a folder, and a bare file name', async () => {
    const res = await run(
      'import zipfile, os',
      "with zipfile.ZipFile('/output/all.zip', 'w') as z: z.writestr('a.txt', 'a')",
      "open('/output/paper.pdf', 'wb').write(b'%PDF-1.4 sample')",
      "os.makedirs('/output/data/raw')",
      "open('/output/data/raw/rows.tsv', 'w').write('a\\tb')",
      "open('notes.md', 'w').write('# Notes')"
    );
    const types = Object.fromEntries(madeBy(res)!.files.map((f) => [f.name, f.mimeType]));
    expect(types).toEqual({
      'all.zip': 'application/zip',
      'paper.pdf': 'application/pdf',
      'data/raw/rows.tsv': 'text/tab-separated-values',
      'notes.md': 'text/markdown'
    });
    expect(madeBy(res)!.title).toBe('4 files');
  }, 60000);

  it('sends a picture to the picture card only', async () => {
    const png = (await sharp({ create: { width: 2, height: 2, channels: 3, background: '#224466' } }).png().toBuffer()).toString('base64');
    const res = await run('import base64', `open('/output/dot.png', 'wb').write(base64.b64decode('${png}'))`, "open('/output/dot.txt', 'w').write('2 by 2')");
    expect(res.images).toEqual([{ url: `data:image/png;base64,${png}`, title: 'dot.png' }]);
    expect(madeBy(res)!.files.map((f) => f.name)).toEqual(['dot.txt']);
    expect(res.content).toContain('Shown to the person as pictures: dot.png.');

    const alone = await run('import base64', `open('/output/dot.png', 'wb').write(base64.b64decode('${png}'))`);
    expect(alone.artifacts).toBeUndefined();
  }, 60000);

  it('names a file that is too big instead of dropping it, and still gives the others', async () => {
    const res = await run(`open('/output/big.csv', 'w').write('x' * ${MADE_FILE_MAX_BYTES + 1})`, "open('/output/small.csv', 'w').write('a,b')");
    const files = Object.fromEntries(madeBy(res)!.files.map((f) => [f.name, f]));
    expect(files['small.csv'].dataUrl).toBeTruthy();
    expect(files['big.csv']).toEqual({ name: 'big.csv', mimeType: 'text/csv', size: MADE_FILE_MAX_BYTES + 1, note: 'Too big to keep in the chat: the most is 4 MB a file.' });
    expect(res.content).toMatch(/NOT given to the person: big\.csv \(4\.0 MB\)\. Too big to keep in the chat: the most is 4 MB a file\./);
    expect(res.content).not.toMatch(/Download button: [^.]*big\.csv/);
  }, 60000);

  it('holds all files of a run to the room of one message, and names what no longer fits', async () => {
    const res = await run("for n in 'abc':", `    open(f'/output/{n}.bin', 'wb').write(bytes(${3 * 1024 * 1024 - 1024}))`, "open('/output/huge.bin', 'wb').write(bytes(18 * 1024 * 1024))");
    const files = madeBy(res)!.files;
    expect(files.filter((f) => f.dataUrl).map((f) => f.name)).toEqual(['a.bin', 'b.bin']);
    expect(files.reduce((sum, f) => sum + (f.dataUrl?.length ?? 0), 0)).toBeLessThanOrEqual(MADE_FILES_MAX_CHARS);
    expect(files.find((f) => f.name === 'c.bin')!.note).toBe('Left out: the most is 6 MB for all files of one run.');
    expect(files.find((f) => f.name === 'huge.bin')!.note).toMatch(/^Too big/);
  }, 60000);

  it('says when a script wrote anywhere else', async () => {
    const res = await run("open('/tmp/report.csv', 'w').write('a,b')", "print('saved')");
    expect(res.artifacts).toBeUndefined();
    expect(res.content).toContain('Written outside /output, so it is gone and the person cannot get it: /tmp/report.csv.');
  }, 60000);

  it('returns a page and says that pages belong in the answer', async () => {
    const res = await run("open('/output/game.html', 'w').write('<!doctype html><html><body>Hi</body></html>')");
    expect(madeBy(res)!.files[0]).toMatchObject({ name: 'game.html', mimeType: 'text/html' });
    expect(res.content).toContain(PAGE_RULE);
    // The rule also holds when the script only prints the page.
    const printed = await run("print('<canvas id=c></canvas><script>draw()</script>')");
    expect(printed.content).toContain(PAGE_RULE);
    expect((await run("print('plain')")).content).not.toContain(PAGE_RULE);
  }, 60000);

  it('tells the model the same rules up front', () => {
    const { description } = makeRunPythonTool();
    expect(description).toContain(PAGE_RULE);
    expect(description).toMatch(/never link to its path/);
    expect(description).toMatch(/import them normally at the top \(checking for them first says they are missing\)/);
  });
});
