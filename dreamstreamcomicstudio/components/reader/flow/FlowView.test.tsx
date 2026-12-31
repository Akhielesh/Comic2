// @vitest-environment jsdom
// A document and a book as they stand on the page: nothing of a file arrives as markup or asks anybody for anything, links
// are told and not followed, and marks, notes and what is marked by hand answer the reader.
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { docx, drawing, epub, p, png, r } from '../../../packages/platform-read/src/words.testkit';
import type { OpenFile, ReaderHandle, ReaderPosition, ReaderType } from '../../../services/reader/types';
import bookAdapter from '../adapters/book';
import docAdapter from '../adapters/doc';
import { fakeFile } from '../reader.testkit';
import type { FlowDoc } from './flowDoc';

const TYPE: ReaderType = { size: 0, face: 'serif', width: 'normal', spacing: 'normal' };
/** The browser of the tests knows no `arrayBuffer`. */
const blobOf = (bytes: Uint8Array): Blob => Object.assign(new Blob([bytes as BlobPart]), { arrayBuffer: async () => bytes.slice().buffer });
const fileOf = (bytes: Uint8Array, name: string, kind: 'doc' | 'book', format: 'docx' | 'epub'): OpenFile => fakeFile({ name, kind, format, blob: blobOf(bytes) });

let docs: [typeof docAdapter, FlowDoc][] = [];
const open = async (bytes: Uint8Array, kind: 'doc' | 'book' = 'doc', type: ReaderType = TYPE) => {
  const adapter = kind === 'doc' ? docAdapter : bookAdapter;
  const file = fileOf(bytes, kind === 'doc' ? 'Plan.docx' : 'Ford.epub', kind, kind === 'doc' ? 'docx' : 'epub');
  const doc = await adapter.load(file, { signal: new AbortController().signal, progress: () => undefined });
  docs.push([adapter, doc]);
  const told = { handle: null as ReaderHandle | null, at: null as ReaderPosition | null, onLink: vi.fn(), onMark: vi.fn(), onSelect: vi.fn() };
  const View = adapter.View;
  const out = render(
    <View file={file} doc={doc} zoom="width" night={false} type={type} onReady={(h) => (told.handle = h)} onMove={(at) => (told.at = at)} onSelect={told.onSelect} onMark={told.onMark} onLink={told.onLink} onZoom={() => undefined} onOpen={() => undefined} />
  );
  return { ...out, doc, told, handle: told.handle as unknown as ReaderHandle };
};

/** The browser of the tests lays nothing out: every box is as large as the view. */
const withRoom = (): void => {
  const box = () => new DOMRect(0, 0, 640, 600);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(box);
  Range.prototype.getBoundingClientRect = box;
  Range.prototype.getClientRects = () => [box()] as unknown as DOMRectList;
};
const made: string[] = [];
const gone: string[] = [];
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('A file asked for something.'))));
  URL.createObjectURL = vi.fn(() => {
    made.push(`blob:here/${made.length}`);
    return made[made.length - 1];
  });
  URL.revokeObjectURL = vi.fn((url: string) => void gone.push(url));
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
  for (const [adapter, doc] of docs) adapter.dispose?.(doc);
  docs = [];
  made.length = gone.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NOTES = `<w:footnote w:id="2">${p('Measured by <b>hand</b>.'.replace(/</g, '&lt;'))}</w:footnote>`;
const plan = (): Uint8Array =>
  docx({
    body: [
      p('The plan', '<w:pStyle w:val="Heading1"/>'),
      p(`${r('Water &lt;img src=x onerror=alert(1)&gt; stood ')}<w:hyperlink r:id="rId9">${r('high')}</w:hyperlink>${r(' in March')}<w:r><w:footnoteReference w:id="2"/></w:r>${r('.')}`),
      p(drawing('rId8', 120, 60, 'The ford')),
      p(`<w:hyperlink r:id="rId7">${r('a trap')}</w:hyperlink>`)
    ].join(''),
    styles: '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>',
    footnotes: NOTES,
    rels: [
      ['rId9', 'hyperlink', 'https://example.org/levels', true],
      ['rId7', 'hyperlink', 'javascript:alert(1)', true],
      ['rId8', 'image', 'media/a.png']
    ],
    more: [{ name: 'word/media/a.png', data: png(120, 60) }]
  });

describe('a Word file on the page', () => {
  it('its words are words: no markup, script or address of its own comes through', async () => {
    const { container, doc } = await open(plan());
    expect(screen.getByRole('heading', { name: 'The plan' })).toBeTruthy();
    expect(container.textContent).toContain('Water <img src=x onerror=alert(1)> stood high in March');
    expect(container.querySelectorAll('script,iframe,object,embed,form,style,link')).toHaveLength(0);
    for (const img of container.querySelectorAll('img')) expect(img.getAttribute('src')).toMatch(/^blob:/);
    for (const el of container.querySelectorAll('*')) for (const { name, value } of Array.from(el.attributes)) expect(name.startsWith('on') || /^javascript:/i.test(value)).toBe(false);
    expect(doc.outline).toEqual([expect.objectContaining({ title: 'The plan', depth: 0 })]);
  });
  it('a link is told to the reader and never followed', async () => {
    const { told } = await open(plan());
    const link = screen.getByText('high').closest('a')!;
    expect(link.getAttribute('title')).toBe('https://example.org/levels');
    expect(fireEvent.click(link)).toBe(false);
    expect(told.onLink).toHaveBeenCalledExactlyOnceWith({ url: 'https://example.org/levels' });
    // What is not https, http or mailto is words only.
    expect(screen.getByText('a trap').closest('a')).toBeNull();
  });
  it('a note opens beside its sign, and Escape closes it and not the reader', async () => {
    await open(plan());
    const sign = screen.getByRole('button', { name: /^Note 1/ });
    fireEvent.click(sign);
    const note = await screen.findByLabelText('Note 1', { selector: '[data-reader-floating], [role="dialog"], [role="group"], [role="region"]' });
    expect(within(note).getByText(/Measured by <b>hand/)).toBeTruthy();
    const heard = vi.fn();
    document.addEventListener('keydown', heard);
    fireEvent.keyDown(sign, { key: 'Escape' });
    document.removeEventListener('keydown', heard);
    expect(screen.queryByText('Close')).toBeNull();
    expect(document.querySelector('[data-reader-floating]')).toBeNull();
  });
  it('a run of letters longer than any word is not parted as a word would be', async () => {
    const { container } = await open(docx({ body: [p('word '.repeat(2000)), p(`Begin ${'a'.repeat(3000)} end`), p('The end')].join('') }));
    const parted = [...container.querySelectorAll<HTMLElement>('.flow-b')].map((el) => el.style.hyphens || 'as the page');
    expect(parted).toEqual(['as the page', 'manual', 'as the page']);
  });

  it('its pictures are let go with it', async () => {
    const { doc, unmount } = await open(plan());
    expect(made).toHaveLength(1);
    unmount();
    docAdapter.dispose?.(doc);
    expect(gone).toEqual(made.slice(0, 1));
  });
  it('says what it can do, and where one is', async () => {
    withRoom();
    const { handle, told } = await open(plan());
    expect(handle.capabilities).toMatchObject({ find: true, outline: true, highlight: true, type: true, listen: true, zoom: false, night: false });
    expect(handle.capabilities.paged).toBeUndefined();
    expect(handle.capabilities.steps).toBeUndefined();
    expect(told.at).toMatchObject({ place: { in: 'block' } });
  });
});

describe('what is marked', () => {
  const mark = (words: string, node: Element, to?: [Element, number]): void => {
    const find = (el: Element, text: string): [Text, number] => {
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) if (n.data.includes(text)) return [n, n.data.indexOf(text)];
      throw new Error(`no "${text}"`);
    };
    const [from, at] = find(node, words);
    const range = document.createRange();
    range.setStart(from, at);
    if (to) range.setEnd(to[0].firstChild as Text, to[1]);
    else range.setEnd(from, at + words.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
  };
  it('by hand becomes a passage with its place, and a note’s sign inside it is not one of its letters', async () => {
    const { handle, container, told } = await open(plan());
    const block = Array.from(container.querySelectorAll('[data-b]')).find((el) => el.textContent?.includes('stood'))!;
    act(() => mark('stood', block));
    fireEvent(document, new Event('selectionchange'));
    expect(told.onSelect).toHaveBeenCalled();
    const picked = handle.selection()!;
    expect(picked).toMatchObject({ text: 'stood', label: 'The plan', from: { in: 'block', block: (block as HTMLElement).dataset.b } });
    expect(picked.before?.endsWith('onerror=alert(1)> ')).toBe(true);
    // The full stop after the sign: the sign itself does not count.
    act(() => mark('.', block));
    const stop = handle.selection()!;
    expect(stop.text).toBe('.');
    expect(stop.before?.endsWith('high in March')).toBe(true);
  });
  it('is drawn with its id in every piece, says that it has a note, and answers a press', async () => {
    const { handle, container, told } = await open(plan());
    const hits = [];
    for await (const hit of handle.find('stood high in', { signal: new AbortController().signal })) hits.push(hit);
    expect(hits).toHaveLength(1);
    act(() => handle.setMarks([{ id: 'mine', as: 'highlight', hue: 4, noted: true, passage: { text: hits[0].match, from: hits[0].place, label: '' } }]));
    const pieces = Array.from(container.querySelectorAll('mark[data-mark="mine"]'));
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.map((m) => m.textContent).join('')).toBe('stood high in');
    expect(screen.getAllByLabelText('Has a note or an answer')).toHaveLength(1);
    window.getSelection()?.removeAllRanges();
    fireEvent.click(pieces[0]);
    expect(told.onMark).toHaveBeenCalledWith('mine');
    act(() => handle.setMarks([]));
    expect(container.querySelector('mark')).toBeNull();
  });
  it('is copied as its words', async () => {
    const { container } = await open(plan());
    const block = Array.from(container.querySelectorAll('[data-b]')).find((el) => el.textContent?.includes('stood'))!;
    act(() => mark('stood', block));
    const setData = vi.fn();
    const copy = Object.assign(new Event('copy', { bubbles: true, cancelable: true }), { clipboardData: { setData } });
    act(() => void document.dispatchEvent(copy));
    expect(setData).toHaveBeenCalledWith('text/plain', 'stood');
  });
});

describe('a book', () => {
  const chapters = 30;
  const novel = (): Uint8Array =>
    epub({
      pages: Array.from({ length: chapters }, (_, i): [string, string] => [`c${i}.xhtml`, `<h1 id="t">Chapter ${i + 1}</h1>${Array.from({ length: 12 }, (__, k) => `<p>Line ${k + 1} of ${i + 1}. ${'The lamp burned on the wall of the ford. '.repeat(12)}</p>`).join('')}`]),
      nav: Array.from({ length: chapters }, (_, i) => `<li><a href="c${i}.xhtml#t">Chapter ${i + 1}</a></li>`).join('')
    });
  it('has chapters, and only what is near the view stands on the page', async () => {
    withRoom();
    const { handle, container, told, doc } = await open(novel(), 'book');
    expect(handle.capabilities).toMatchObject({ paged: true, steps: { count: chapters, one: 'chapter', many: 'chapters' } });
    expect(container.querySelectorAll('[data-b]').length).toBeLessThan(doc.leaves.length / 4);
    expect(told.at).toMatchObject({ step: 0, label: 'Chapter 1' });
    expect(screen.getByText(/left in this chapter$/)).toBeTruthy();
  });
  it('finds and goes to what is not drawn yet, and marks it there', async () => {
    const { handle, container } = await open(novel(), 'book');
    expect(container.textContent).not.toContain('Line 7 of 24.');
    const hits = [];
    for await (const hit of handle.find('line 7 of 24', { signal: new AbortController().signal })) hits.push(hit);
    expect(hits).toMatchObject([{ label: 'Chapter 24' }]);
    act(() => handle.setMarks([{ id: 'hit', as: 'current-hit', passage: { text: hits[0].match, from: hits[0].place, label: '' } }]));
    act(() => handle.goTo(hits[0].place));
    expect(container.querySelector('mark[data-mark="hit"]')?.textContent).toBe('Line 7 of 24');
    expect(container.textContent).not.toContain('Line 7 of 1.');
  });
  it('keeps the line that is read where it is when it goes to full screen and back', async () => {
    // Lines are half as tall in twice the width; the room above the drawn stretches and the room for a phone's bar count.
    const now = { width: 560 };
    const scroller = (): HTMLElement => document.querySelector('[data-reader-scroll]') as HTMLElement;
    const rect = function (this: Element): DOMRect {
      const lines = [...document.querySelectorAll('.flow [data-b]')];
      const own = lines.filter((l) => l === this || (this.hasAttribute('data-chunk') && this.contains(l)));
      if (!own.length) return new DOMRect(0, 0, now.width, 600);
      const tall = now.width < 700 ? 60 : 30;
      const above = parseFloat(scroller().style.paddingTop) || 0;
      const room = parseFloat((document.querySelector('.flow')?.firstElementChild as HTMLElement).style.height) || 0;
      return new DOMRect(0, above + room + lines.indexOf(own[0]) * tall - scroller().scrollTop, now.width, own.length * tall);
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(rect);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => now.width);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    const watched: [Element, () => void][] = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly tell: (e: { target: Element }[]) => void) {}
      observe(el: Element): void { watched.push([el, () => this.tell([{ target: el }])]); }
      unobserve(): void {}
      disconnect(): void {}
    });
    const { handle, container } = await open(novel(), 'book');
    const hits = [];
    for await (const hit of handle.find('Line 7 of 9', { signal: new AbortController().signal })) hits.push(hit);
    act(() => handle.goTo(hits[0].place));
    const line = (): number => Math.round(([...container.querySelectorAll('.flow [data-b]')].find((el) => el.textContent?.includes('Line 7 of 9.')) as Element).getBoundingClientRect().top);
    const become = (width: number, bar: string): void => {
      now.width = width;
      scroller().style.paddingTop = bar;
      act(() => watched.filter(([el]) => el === scroller()).forEach(([, tell]) => tell()));
    };
    const opened = line();
    expect(opened).toBeGreaterThan(0);
    // For one moment it stands under the bar of a phone, which then goes.
    become(1200, '48px');
    expect(line()).toBe(opened + 48);
    scroller().style.paddingTop = '';
    act(() => void fireEvent.scroll(scroller()));
    expect(line()).toBe(opened);
    become(560, '');
    expect(line()).toBe(opened);
  });
  it('reads on from chapter to chapter', async () => {
    const { handle } = await open(novel(), 'book');
    const [first, second] = await handle.outline();
    expect((await handle.wordsAt(first.place)).startsWith('Chapter 1')).toBe(true);
    expect(handle.wordsAfter?.(first.place)).toEqual(second.place);
  });
  it('turned page by page it hears the keys, and the ends of the book go through the reader', async () => {
    const { handle, told, container } = await open(novel(), 'book', { ...TYPE, flow: 'pages' });
    expect(container.querySelector('[data-turned]')).toBeTruthy();
    expect(handle.key?.('End', false)).toBe(true);
    expect(told.onLink).toHaveBeenLastCalledWith({ place: expect.objectContaining({ in: 'block' }) });
    expect(handle.key?.('ArrowRight', false)).toBe(true);
    expect(handle.key?.('a', false)).toBe(false);
  });
});

describe('what cannot be read', () => {
  const trouble = (bytes: Uint8Array, kind: 'doc' | 'book' = 'doc') =>
    (kind === 'doc' ? docAdapter : bookAdapter)
      .load(fileOf(bytes, 'x', kind, kind === 'doc' ? 'docx' : 'epub'), { signal: new AbortController().signal, progress: () => undefined })
      .then(() => null, (e: { name: string; trouble?: string }) => `${e.name} ${e.trouble}`);
  it('is said by its own reason', async () => {
    expect(await trouble(plan().slice(0, 400))).toBe('ReaderError damaged');
    expect(await trouble(docx({ body: '' }))).toBe('ReaderError empty');
    const locked = epub({
      pages: [['c.xhtml', '<p>x</p>']],
      more: [{ name: 'META-INF/encryption.xml', data: '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#"><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="OPS/c.xhtml"/></CipherData></EncryptedData></encryption>' }]
    });
    expect(await trouble(locked, 'book')).toMatch(/^ReaderError (unsupported|refused)$/);
  });
});
