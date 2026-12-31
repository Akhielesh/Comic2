// @vitest-environment jsdom
// The readers for plain words, code, pictures, sound, zips, Markdown and everything else: what a file says stays words, no
// file asks anybody for anything by being opened, and each does what its page promises.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FindHit, OpenFile, OpenRequest, ReaderAdapter, ReaderHandle, ReaderKind, ReaderPosition, ReaderType } from '../../../services/reader/types';
import { ToastHost } from '../../ds/Toast';
import { MarkdownDoc } from '../marked/markdownDoc';
import { MediaView } from '../media/MediaView';
import type { MediaFile } from '../media/mediaFile';
import { fakeFile } from '../reader.testkit';
import code from './code';
import markdown from './markdown';
import other from './other';
import text from './text';
import zip from './zip';

const downloads = vi.hoisted(() => ({ blob: vi.fn() }));
vi.mock('../../../services/download', () => ({ downloadBlob: downloads.blob }));

const TYPE: ReaderType = { size: 0, face: 'serif', width: 'normal', spacing: 'normal' };
const bytesOf = (words: string): Uint8Array => new TextEncoder().encode(words);
/** The browser of the tests knows no `arrayBuffer`. */
const blobOf = (bytes: Uint8Array): Blob => Object.assign(new Blob([bytes as BlobPart]), { arrayBuffer: async () => bytes.slice().buffer });

let ends: (() => void)[] = [];
const showView = <D,>(View: ReaderAdapter<D>['View'], doc: D, file: OpenFile, more: object = {}) => {
  const told = { handle: null as ReaderHandle | null, at: null as ReaderPosition | null, onLink: vi.fn(), onMark: vi.fn(), onSelect: vi.fn(), onOpen: vi.fn<(r: OpenRequest) => void>() };
  const out = render(
    <>
      <View file={file} doc={doc} zoom="width" night={false} type={TYPE} onReady={(h) => (told.handle = h)} onMove={(at) => (told.at = at)} onSelect={told.onSelect} onMark={told.onMark} onLink={told.onLink} onZoom={() => undefined} onOpen={told.onOpen} {...more} />
      <ToastHost />
    </>
  );
  return { ...out, told, handle: () => told.handle as ReaderHandle };
};
const open = async <D,>(adapter: ReaderAdapter<D>, bytes: Uint8Array | string, name: string, kind: ReaderKind, more: Partial<OpenFile> = {}) => {
  const file = fakeFile({ name, kind, blob: blobOf(typeof bytes === 'string' ? bytesOf(bytes) : bytes), ...more });
  const doc = await adapter.load(file, { signal: new AbortController().signal, progress: () => undefined });
  ends.push(() => adapter.dispose?.(doc));
  return { ...showView(adapter.View, doc, file), doc, file };
};
const hitsOf = async (handle: ReaderHandle, words: string): Promise<FindHit[]> => {
  const hits: FindHit[] = [];
  for await (const hit of handle.find(words, { signal: new AbortController().signal })) hits.push(hit);
  return hits;
};

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('A file asked for something.'))));
  URL.createObjectURL = vi.fn(() => 'blob:here/1');
  URL.revokeObjectURL = vi.fn();
  const box = () => new DOMRect(0, 0, 640, 600);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(box);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(640);
  Range.prototype.getBoundingClientRect = box;
  Range.prototype.getClientRects = () => [box()] as unknown as DOMRectList;
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  ends.forEach((end) => end());
  ends = [];
  localStorage.clear();
  downloads.blob.mockClear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('plain words', () => {
  it('shows markup as the letters it is written with', async () => {
    const { container } = await open(text, 'Dear all,\n<img src="https://site.example/x.png" onerror="alert(1)"><script>alert(2)</script>\n', 'letter.txt', 'text');
    expect(container.querySelector('img, script')).toBeNull();
    expect(container.querySelector('.lines')!.textContent).toContain('<script>alert(2)</script>');
  });

  it('tells where a web address leads and does not go there', async () => {
    const { container, told } = await open(text, 'The table is at https://tides.example/table and nowhere else.\n', 'note.txt', 'text');
    const link = container.querySelector<HTMLElement>('[data-link]')!;
    expect(link.dataset.link).toBe('https://tides.example/table');
    fireEvent.click(link);
    expect(told.onLink).toHaveBeenCalledWith({ url: 'https://tides.example/table' });
  });

  it('is refused when there is nothing in it', async () => {
    await expect(open(text, '  \n\n', 'empty.txt', 'text')).rejects.toMatchObject({ trouble: 'empty' });
  });

  it('finds words and gives them their place', async () => {
    const { handle } = await open(text, 'High water at noon.\n\nLow water in the evening.\n', 'note.txt', 'text');
    const hits = await hitsOf(handle(), 'water');
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ match: 'water', before: 'High ' });
  });
});

describe('code', () => {
  const PROGRAM = 'export const high = 5; // metres\nconst low = 1;\nexport default high - low;\n';

  it('has a number on each line, colours from its tree, and goes to a line', async () => {
    const { container, told } = await open(code, PROGRAM, 'water.ts', 'code', { language: 'typescript', label: 'TypeScript' });
    expect(container.querySelectorAll('[data-row]')).toHaveLength(3);
    await waitFor(() => expect(container.querySelectorAll('.lines span[class*="code-"], .lines [class*="part"]').length + container.querySelectorAll('.lines [data-row] span').length).toBeGreaterThan(0));
    expect(screen.getByText(/TypeScript · 3 lines/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Line 1$/ }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Go to line' }), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(told.onLink).toHaveBeenCalledWith({ place: { in: 'line', line: 3 } });
  });

  it('keeps the choice of broken lines', async () => {
    const first = await open(code, PROGRAM, 'water.ts', 'code');
    expect(screen.getByRole('button', { name: 'Wrap' }).getAttribute('aria-pressed')).toBe('false');
    act(() => void first.handle().key!('w', false));
    expect(screen.getByRole('button', { name: 'Wrap' }).getAttribute('aria-pressed')).toBe('true');
    first.unmount();
    await open(code, PROGRAM, 'water.ts', 'code');
    expect(screen.getByRole('button', { name: 'Wrap' }).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('a zip', () => {
  const made = (names: string[]) => zipSync(Object.fromEntries(names.map((n) => [n, bytesOf(`words of ${n}`)])));
  const NAMES = ['read me.txt', 'trip/day 1.txt', 'trip/day 2.txt', 'trip/maps/harbour.svg', 'a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt'];

  it('lists what is in it, opens a file from it and gives one file', async () => {
    const { told, file } = await open(zip, made(NAMES), 'trip.zip', 'zip');
    const tree = screen.getByRole('tree', { name: 'Files in trip.zip' });
    expect(within(tree).getAllByRole('treeitem')).toHaveLength(NAMES.length + 2);
    fireEvent.click(within(tree).getByText('day 2.txt'));
    expect(told.onOpen).toHaveBeenCalledWith(expect.objectContaining({ name: 'day 2.txt', source: { from: 'zip', parent: file.key, path: 'trip/day 2.txt' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Download harbour.svg' }));
    await waitFor(() => expect(downloads.blob).toHaveBeenCalledWith(expect.any(Blob), 'harbour.svg'));
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    expect(downloads.blob).toHaveBeenLastCalledWith(file.blob, 'trip.zip');
  });

  it('finds by name and is moved through with the keys', async () => {
    const { handle, told } = await open(zip, made(NAMES), 'trip.zip', 'zip');
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'harb' } });
    expect(screen.getAllByRole('treeitem').map((r) => r.textContent)).toEqual([expect.stringContaining('trip'), expect.stringContaining('maps'), expect.stringContaining('harbour.svg')]);
    act(() => void handle().key!('End', false));
    act(() => void handle().key!('Enter', false));
    expect(told.onOpen).toHaveBeenCalledWith(expect.objectContaining({ name: 'harbour.svg' }));
  });

  it('is refused when it is broken', async () => {
    await expect(open(zip, made(NAMES).slice(0, 200), 'trip.zip', 'zip')).rejects.toMatchObject({ trouble: 'damaged' });
  });
});

describe('sound', () => {
  const media = (more: Partial<MediaFile> = {}): MediaFile => ({ url: 'blob:here/1', video: false, seconds: 600, soundOnly: false, captions: [], end: () => undefined, ...more });
  const file = fakeFile({ name: 'Bells.mp3', kind: 'audio', label: 'MP3 sound' });
  const player = () => document.querySelector('audio')!;

  it('starts where it was left, skips fifteen seconds and keeps the speed', () => {
    const view = showView(MediaView as never, media(), file, { start: { in: 'time', seconds: 60 } });
    expect(player().currentTime).toBe(60);
    fireEvent.click(screen.getByRole('button', { name: /^Forward 15 seconds/ }));
    expect(player().currentTime).toBe(75);
    act(() => void view.handle().key!('ArrowLeft', false));
    act(() => void view.handle().key!('j', false));
    expect(player().currentTime).toBe(45);
    act(() => void view.handle().key!('.', false));
    expect(player().playbackRate).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole('button', { name: /^Play/ }));
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    view.unmount();
    showView(MediaView as never, media(), file);
    expect(player().playbackRate).toBeGreaterThan(1);
  });

  it('can be searched and asked about once it has captions, and shows them as words', async () => {
    const view = showView(MediaView as never, media({ captions: [{ name: 'English', cues: [{ from: 1, to: 3, text: 'The bell <b>rang</b>' }, { from: 40, to: 44, text: 'Nobody came' }] }] }), file);
    expect(view.handle().capabilities).toMatchObject({ find: true, select: true });
    expect(document.querySelector('b')).toBeNull();
    const [hit] = await hitsOf(view.handle(), 'nobody');
    expect(hit).toMatchObject({ place: { in: 'time', seconds: 40 }, label: '0:40' });
    act(() => view.handle().goTo(hit.place));
    expect(player().currentTime).toBe(40);
    view.unmount();
    expect(showView(MediaView as never, media(), file).handle().capabilities).toMatchObject({ find: false, select: false });
  });
});

describe('Markdown', () => {
  const PAGE = `---
title: Harbour notes
---

# The *harbour*

A [table](https://tides.example/table), a [bad one](javascript:alert(1)) and a note.[^1]

![The quay](https://pictures.example/quay.png) ![Also](//pictures.example/two.png)

<img src="https://tracker.example/x.gif" onerror="alert(1)"><script>alert(2)</script><iframe src="https://site.example"></iframe>

## High water

- [x] Measured
- [ ] Printed

| Day | Metres |
| --- | ---: |
| Monday | 5.1 |

[^1]: By hand.
`;

  it('is set like a document, runs nothing and fetches nothing', async () => {
    const { container, handle } = await open(markdown, PAGE, 'notes.md', 'markdown');
    expect(container.querySelector('script, iframe, img[src*="example"]')).toBeNull();
    expect(container.innerHTML).not.toContain('javascript:');
    expect(container.querySelector('table')).not.toBeNull();
    expect((await handle().outline()).map((o) => o.title)).toEqual(['The harbour', 'High water']);
    expect(screen.getByText(/3 pictures are on the web, at pictures\.example and tracker\.example\./)).toBeTruthy();
  });

  it('gets its pictures when it is asked to, without saying who asked', async () => {
    const asked: HTMLImageElement[] = [];
    vi.stubGlobal('Image', function Picture() {
      const img = document.createElement('img');
      Object.defineProperty(img, 'src', { get: () => img.dataset.src ?? '', set: (v: string) => { img.dataset.src = v; if (v) { asked.push(img); queueMicrotask(() => (v.includes('tracker') ? img.onerror?.(new Event('error')) : img.onload?.(new Event('load')))); } } });
      return img;
    });
    const { container } = await open(markdown, PAGE, 'notes.md', 'markdown');
    expect(asked).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show them' }));
    await screen.findByText('1 of 3 pictures did not load.');
    expect(asked.every((img) => img.referrerPolicy === 'no-referrer')).toBe(true);
    const shown = container.querySelector<HTMLImageElement>('img[src="https://pictures.example/quay.png"]')!;
    expect(shown.getAttribute('referrerpolicy')).toBe('no-referrer');
  });

  it('finds the place an answer names, counted in the letters of the file', async () => {
    const { doc } = await open(markdown, PAGE, 'notes.md', 'markdown');
    const flow = doc.now as MarkdownDoc;
    const spot = flow.spot({ in: 'words', offset: PAGE.indexOf('## High water') });
    expect(spot).not.toBeNull();
    expect(JSON.stringify(spot)).toEqual(JSON.stringify(flow.spot({ in: 'words', offset: PAGE.indexOf('High water') })));
  });
});

describe('a file nobody can draw here', () => {
  it('says what it is and gives the file', async () => {
    const { file } = await open(other, 'MZ..', 'setup.exe', 'other', { label: 'Windows program' });
    expect(screen.getByText(/setup\.exe/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Download' }));
    expect(downloads.blob).toHaveBeenCalledWith(file.blob, 'setup.exe');
  });
});
