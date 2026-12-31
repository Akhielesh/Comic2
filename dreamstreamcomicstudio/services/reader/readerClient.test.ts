// @vitest-environment node
// The worker behind an open file: its jobs, its end, and what happens when it dies, hangs or cannot start at all.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeZip } from '../../packages/platform-read/src/zip.testkit';
import { READ_CAPS } from '../../packages/platform-read/src/caps';
import { __resetReaderWorkers, readerClient, readOnce } from './readerClient';
import { ReaderError } from './types';

type Message = Record<string, unknown>;
type Mode = 'works' | 'refused' | 'never-starts' | 'dies' | 'hangs';
let mode: Mode = 'works';
const started: FakeWorker[] = [];

/** The real worker file, run beside the test with messages that are cloned and handed over as a browser does. */
class FakeWorker {
  onmessage: ((e: { data: Message }) => void) | null = null;
  onerror: ((e: { preventDefault?: () => void }) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  ended = false;
  given: Message[] = [];
  private inside: Promise<{ onmessage: ((e: { data: Message }) => void) | null }>;
  constructor() {
    if (mode === 'refused') throw new DOMException('no workers here', 'SecurityError');
    started.push(this);
    const port = {
      onmessage: null as ((e: { data: Message }) => void) | null,
      postMessage: (message: Message, transfer: Transferable[] = []) => {
        const data = structuredClone(message, { transfer });
        setTimeout(() => !this.ended && this.onmessage?.({ data }), 0);
      }
    };
    this.inside = (async () => {
      if (mode === 'never-starts') {
        setTimeout(() => !this.ended && this.onerror?.({}), 0);
        return port;
      }
      if (mode === 'hangs') return port;
      vi.resetModules();
      vi.stubGlobal('self', port);
      await import('./reader.worker');
      return port;
    })();
  }
  postMessage(message: Message): void {
    this.given.push(message);
    const data = structuredClone(message);
    void this.inside.then((port) => {
      if (this.ended) return;
      if ('job' in message && mode === 'dies') setTimeout(() => !this.ended && this.onerror?.({ preventDefault: () => undefined }), 0);
      else port.onmessage?.({ data });
    });
  }
  terminate(): void {
    this.ended = true;
  }
}

const zip = new Blob([makeZip([{ name: 'a.txt', data: 'hello' }, { name: 'pictures/b.bin', data: new Uint8Array(5000).fill(7) }, { name: '../out.txt', data: 'x' }]) as Uint8Array<ArrayBuffer>]);
const text = new Blob(['naïve words']);
const why = async (work: Promise<unknown>): Promise<string> => work.then(() => 'done', (e: unknown) => (e instanceof ReaderError ? e.trouble : (e as Error).name));

beforeEach(() => {
  mode = 'works';
  started.length = 0;
  __resetReaderWorkers();
  vi.stubGlobal('Worker', FakeWorker);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('readerClient', () => {
  it('runs jobs in one worker, which gets the file once', async () => {
    const client = readerClient(zip);
    const list = await client.run('zip-list', {});
    expect(list.files.map((f) => f.path)).toEqual(['a.txt', 'pictures/b.bin']);
    expect(list.leftOut).toBe(1);
    const bytes = await client.run('zip-file', { path: 'pictures/b.bin' });
    expect(bytes).toHaveLength(5000);
    expect(started).toHaveLength(1);
    expect(started[0].given.filter((m) => 'file' in m)).toHaveLength(1);
    client.end();
    expect(started[0].ended).toBe(true);
  });

  it('answers several jobs asked for at once', async () => {
    const client = readerClient(text);
    const all = await Promise.all([client.run('words', {}), client.run('words', { encoding: 'windows-1252' }), client.run('words', {})]);
    expect(all.map((a) => a.text)).toEqual(['naïve words', 'naÃ¯ve words', 'naïve words']);
    client.end();
  });

  it('says why in the reader\'s own terms, and goes on working', async () => {
    const client = readerClient(text);
    expect(await why(client.run('zip-list', {}))).toBe('damaged');
    expect((await client.run('words', {})).text).toBe('naïve words');
    const locked = new Blob([makeZip([{ name: 'a', data: 'x', locked: true }]) as Uint8Array<ArrayBuffer>]);
    expect(await why(readOnce(locked, 'zip-file', { path: 'a' }))).toBe('password');
    client.end();
  });

  it('is ended with the file: what still runs is let go of', async () => {
    mode = 'hangs';
    const client = readerClient(zip);
    const running = why(client.run('zip-list', {}));
    client.end();
    expect(await running).toBe('AbortError');
    expect(started[0].ended).toBe(true);
  });

  it('letting go of a job ends its worker, and the one that waits behind it gets a new one', async () => {
    mode = 'hangs';
    const client = readerClient(text);
    const stop = new AbortController();
    const first = why(client.run('zip-list', {}, { signal: stop.signal }));
    const second = client.run('words', {});
    mode = 'works';
    stop.abort();
    expect(await first).toBe('AbortError');
    expect((await second).text).toBe('naïve words');
    expect(started).toHaveLength(2);
    expect(started[0].ended).toBe(true);
    expect(await why(client.run('words', {}, { signal: stop.signal }))).toBe('AbortError');
    client.end();
  });

  it('a file that takes too long is stopped at the limit and said to be slow', async () => {
    mode = 'hangs';
    const client = readerClient(zip, { ...READ_CAPS, firstContentMs: 30 });
    expect(await why(client.run('zip-list', {}))).toBe('slow');
    expect(started[0].ended).toBe(true);
    client.end();
  });

  it('a worker that dies fails its job once, not the page, and the next job starts a new one', async () => {
    mode = 'dies';
    const client = readerClient(text);
    expect(await why(client.run('words', {}))).toBe('failed');
    mode = 'works';
    expect((await client.run('words', {})).text).toBe('naïve words');
    expect(started).toHaveLength(2);
    client.end();
  });

  it.each(['refused', 'never-starts'] as const)('where workers cannot start (%s) the page does the work', async (how) => {
    mode = how;
    const client = readerClient(text);
    const both = await Promise.all([client.run('words', {}), client.run('words', {})]);
    expect(both.map((b) => b.text)).toEqual(['naïve words', 'naïve words']);
    const before = started.length;
    expect((await readOnce(zip, 'zip-list', {})).files).toHaveLength(2);
    // It was tried once; the next file does not wait for another failure.
    expect(started).toHaveLength(before);
    client.end();
  });

  it('works in a browser that has no workers at all', async () => {
    vi.stubGlobal('Worker', undefined);
    const client = readerClient(text);
    const both = await Promise.all([client.run('words', {}), client.run('words', {})]);
    expect(both).toHaveLength(2);
    expect(await why(client.run('zip-list', {}))).toBe('damaged');
  });

  it('says a file that was moved since it was chosen is gone', async () => {
    vi.stubGlobal('Worker', undefined);
    const moved = { arrayBuffer: () => Promise.reject(new DOMException('moved', 'NotReadableError')) } as unknown as Blob;
    expect(await why(readOnce(moved, 'words', {}))).toBe('gone');
  });
});
