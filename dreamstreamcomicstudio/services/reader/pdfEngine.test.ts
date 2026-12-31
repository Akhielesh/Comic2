// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { READ_CAPS } from '../../packages/platform-read/src/caps';
import { assetFromDisk, makePdf } from '../../tests/pdfMade';
import { openPdf } from './pdfEngine';

const FILE = makePdf({ pages: Array.from({ length: 3 }, (_, i) => ({ lines: [[72, 100, 12, `Words of page ${i + 1}`]] })) });
const trouble = (promise: Promise<unknown>): Promise<string> => promise.then(() => 'opened', (e: { trouble?: string; name?: string }) => e.trouble ?? e.name ?? 'other');
const wordsOn = async (open: Awaited<ReturnType<typeof openPdf>>, page: number): Promise<string> =>
  (await (await open.pdf.getPage(page)).getTextContent()).items.map((i) => ('str' in i ? i.str : '')).join('');

afterEach(() => vi.unstubAllGlobals());

describe('opening a PDF', () => {
  it('asks for nothing but the reader\'s own files, by name', async () => {
    const asked: string[] = [];
    const outside = vi.fn();
    vi.stubGlobal('fetch', outside);
    const open = await openPdf(FILE, { asset: (name) => (asked.push(name), assetFromDisk(name)) });
    await (await open.pdf.getPage(1)).getOperatorList();
    await open.close();
    expect(outside).not.toHaveBeenCalled();
    expect(asked.length).toBeGreaterThan(0);
    for (const name of asked) expect(name).toMatch(/^(?:cmaps|standard_fonts|wasm)\/[\w.-]+$/);
  });

  it('runs nothing the file brings, and does not load what could', async () => {
    const js = "/OpenAction<</S/JavaScript/JS(app.alert\\('hello'\\))>>/AcroForm<</Fields[]/XFA(<xdp/>)>>";
    const open = await openPdf(makePdf({ pages: [{ lines: [[72, 100, 12, 'Plain words']] }], root: js }), { asset: assetFromDisk });
    expect(await wordsOn(open, 1)).toBe('Plain words');
    expect(open.pdf.isPureXfa).toBeFalsy();
    await open.close();
  });

  it('is closed once, and says so', async () => {
    const open = await openPdf(FILE, { asset: assetFromDisk });
    expect(open.open).toBe(true);
    await open.close();
    await open.close();
    expect(open.open).toBe(false);
  });

  it('refuses a file over the limit before it reads it', async () => {
    const large = new Blob(['x']);
    Object.defineProperty(large, 'size', { value: READ_CAPS.fileBytes + 1 });
    const read = vi.spyOn(large, 'arrayBuffer');
    expect(await trouble(openPdf(large))).toBe('too-large');
    expect(read).not.toHaveBeenCalled();
  });
});

describe('a PDF behind an address', () => {
  const at = 'https://files.example/book.pdf';
  const answering = (ranges: boolean, status = 200) =>
    vi.fn(async (_url: string, how?: { headers?: { Range?: string } }) => {
      const m = /bytes=(\d+)-(\d+)/.exec(how?.headers?.Range ?? '');
      return ranges && m ? new Response(await FILE.slice(Number(m[1]), Number(m[2]) + 1).arrayBuffer(), { status: 206 }) : new Response(status === 200 ? FILE : null, { status });
    });

  it('is read in pieces, without sending who is asking', async () => {
    const fetch = answering(true);
    vi.stubGlobal('fetch', fetch);
    const open = await openPdf({ url: at, size: FILE.size }, { asset: assetFromDisk });
    expect(await wordsOn(open, 3)).toBe('Words of page 3');
    await open.close();
    for (const [url, how] of fetch.mock.calls) {
      expect(url).toBe(at);
      expect(how).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer' });
    }
  });

  it('is not read when it would come whole, and one that is gone says so', async () => {
    vi.stubGlobal('fetch', answering(false, 404));
    expect(await trouble(openPdf({ url: at, size: FILE.size }, { asset: assetFromDisk }))).toBe('gone');
    vi.stubGlobal('fetch', answering(false, 403));
    expect(await trouble(openPdf({ url: at, size: FILE.size }, { asset: assetFromDisk }))).toBe('refused');
  });
});
