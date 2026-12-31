// A drawing (SVG) that somebody opens: how it reaches the browser, and that it leaves nothing of itself behind.
import { Blob as RealBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toOpenFile } from '../../../services/reader/identify';
import type { OpenFile } from '../../../services/reader/types';
import { openPicture } from './pictureFile';

// jsdom's Blob cannot be read; Node's is the one a browser has.
globalThis.Blob = RealBlob as unknown as typeof Blob;

const fileOf = (name: string, words: string): Promise<OpenFile> => toOpenFile(new Blob([words], { type: 'image/svg+xml' }), { name, source: { from: 'bytes' } });
const shown: string[] = [];
const addresses = vi.fn<(blob: Blob) => string>(() => 'blob:x');
const io = () => ({ signal: new AbortController().signal, progress: () => undefined, part: () => undefined }) as never;

beforeEach(() => {
  shown.length = 0;
  vi.stubGlobal('Image', class {
    naturalWidth = 40;
    naturalHeight = 30;
    onload: (() => void) | null = null;
    set src(url: string) {
      shown.push(url);
      queueMicrotask(() => this.onload?.());
    }
    removeAttribute(): void {}
  });
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: addresses, revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a drawing that is opened', () => {
  const words = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 3"><script>top.x = 1</script><style>.a{fill:red}</style><path class="a" d="M0 0h1v1z"/></svg>';
  it('is shown from an address that holds the drawing, never from one that belongs to this app', async () => {
    const file = await fileOf('plan.svg', words);
    expect(file).toMatchObject({ kind: 'image', mime: 'image/svg+xml' });
    expect(file.blob.type).toBe('text/plain');
    const picture = await openPicture(file, io());
    expect(picture).toMatchObject({ drawing: true, width: 40, height: 30 });
    expect(picture.url).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(words)}`);
    expect(shown).toEqual([picture.url]);
    picture.end();
    expect(addresses).not.toHaveBeenCalled();
  });
  it('is not given to the browser when it asks for the same shapes a million times', async () => {
    const steps = Array.from({ length: 22 }, (_, i) => `<g id="a${i + 1}"><use href="#a${i}"/><use href="#a${i}"/></g>`).join('');
    const file = await fileOf('snow.svg', `<svg xmlns="http://www.w3.org/2000/svg"><path id="a0" d="M0 0h1"/>${steps}<use href="#a22"/></svg>`);
    await expect(openPicture(file, io())).rejects.toMatchObject({ trouble: 'too-large' });
    expect(shown).toEqual([]);
  });
});
