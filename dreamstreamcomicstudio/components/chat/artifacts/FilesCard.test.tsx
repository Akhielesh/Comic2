import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FilesArtifact, MadeFile } from '../../../apiTypes';
import { OPENING_FILE_EVENT, type FileOpening } from '../../../services/reader/openFile';
import type { OpenRequest } from '../../../services/reader/types';
import { madeFileDemo, madeFilesDemo, madeFilesTroubleDemo } from '../gallery/madeFilesDemo';
import { TurnPlaceContext } from '../files/turnFiles';
import { ChatPanelContext } from '../panelContext';
import { ChatArtifacts } from './ChatArtifacts';
import { FilesCard } from './FilesCard';
import { bytesOf, factsOf, isFigure, leftWords, pageParts, readFiles, zipName } from './filesCard.model';
import { DensityProvider } from './kit';

const encode = (text: string): string => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
const textFile = (name: string, text: string, more: Partial<MadeFile> = {}): MadeFile => ({
  name, mimeType: 'text/plain', bytes: new TextEncoder().encode(text).length, dataUri: `data:text/plain;base64,${encode(text)}`,
  look: { kind: 'text', text: text.split('\n').slice(0, 40).join('\n'), lines: text.split('\n').length }, ...more
});

/** What the browser was asked to save: the name and the exact bytes. */
const saved: { name: string; blob: Blob }[] = [];
const readBlob = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = reject;
    reader.readAsArrayBuffer(blob);
  });

beforeEach(() => {
  saved.length = 0;
  let last: Blob;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    last = blob;
    return 'blob:made';
  }) as never;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: last });
  });
});
afterEach(() => vi.restoreAllMocks());

const compactly = (data: FilesArtifact) => render(<DensityProvider value="compact"><FilesCard data={data} /></DensityProvider>);

describe('keeping the files', () => {
  it('saves a file byte for byte under its own name, without its folder', async () => {
    render(<FilesCard data={madeFilesDemo} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download opening-costs.xlsx' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download charts/guests.svg' }));
    expect(saved.map((s) => s.name)).toEqual(['opening-costs.xlsx', 'guests.svg']);
    const got = await readBlob(saved[0].blob);
    expect(got).toHaveLength(madeFilesDemo.files[0].bytes);
    expect([...got]).toEqual([...bytesOf(madeFilesDemo.files[0])]);
    expect(saved[0].blob.type).toBe(madeFilesDemo.files[0].mimeType);
  });

  it('saves them all as one zip that holds the same bytes, folders and accents kept', async () => {
    const { default: JSZip } = await import('jszip');
    render(<FilesCard data={{ title: 'Café opening pack', files: [...madeFilesDemo.files, textFile('notes/menü.txt', 'Grüße')] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download all' }));
    expect(saved[0].name).toBe('café-opening-pack.zip');
    const zip = await JSZip.loadAsync(await readBlob(saved[0].blob));
    expect(Object.keys(zip.files).filter((n) => !zip.files[n].dir)).toEqual(['opening-costs.xlsx', 'opening-plan.docx', 'opening.pptx', 'guests-by-day.csv', 'charts/guests.svg', 'notes/menü.txt']);
    expect([...(await zip.file('opening.pptx')!.async('uint8array'))]).toEqual([...bytesOf(madeFilesDemo.files[2])]);
    expect(await zip.file('notes/menü.txt')!.async('string')).toBe('Grüße');
  });

  it('one file: the card is named by it, and Download is spelled out', () => {
    render(<FilesCard data={madeFileDemo} />);
    expect(screen.queryByRole('button', { name: 'Download all' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Download opening-costs.xlsx' }).textContent).toContain('Download');
    expect(screen.getByText('Excel workbook · 2 sheets · 3 KB')).toBeTruthy();
  });
});

describe('a look inside', () => {
  it('a workbook: the first sheet is open, the others are a tab away, figures line up', () => {
    render(<FilesCard data={madeFilesDemo} />);
    expect(screen.getByRole('columnheader', { name: 'Supplier' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '5593' }).className).toContain('text-right');
    expect(screen.getByRole('cell', { name: 'Oak tables' }).className).not.toContain('text-right');
    fireEvent.click(screen.getByRole('tab', { name: 'Staff' }));
    expect(screen.getByRole('columnheader', { name: 'Wages' })).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Supplier' })).toBeNull();
  });

  it('a document, slides, a table that is cut short, a picture', async () => {
    render(<FilesCard data={madeFilesDemo} />);
    const open = (name: RegExp) => fireEvent.click(screen.getAllByRole('button', { name }).find((b) => b.hasAttribute('aria-expanded'))!);
    open(/opening-plan\.docx/);
    expect(await screen.findByText('Spring opening plan')).toBeTruthy();
    expect(screen.getByText('Window sign up, with the opening hours').tagName).toBe('LI');
    expect(screen.getByRole('cell', { name: '21 March' })).toBeTruthy();
    expect(screen.getByText('All its words, without the layout.')).toBeTruthy();
    open(/opening\.pptx/);
    expect(await screen.findByText('Fit and test the espresso machine')).toBeTruthy();
    open(/guests-by-day\.csv/);
    expect(await screen.findByText('The first 12 of 28 rows. The file has them all.')).toBeTruthy();
    open(/guests\.svg/);
    fireEvent.click(await screen.findByRole('button', { name: 'Open the picture charts/guests.svg' }));
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('long text: the start, then all of it', () => {
    const text = Array.from({ length: 90 }, (_, i) => `line ${i + 1}`).join('\n');
    render(<FilesCard data={{ files: [textFile('log.txt', text)] }} />);
    expect(screen.getByText('The first 40 of 90 lines.', { exact: false })).toBeTruthy();
    expect(screen.queryByText(/line 90/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all of it' }));
    expect(screen.getByText(/line 90/)).toBeTruthy();
  });

  it('a file nothing can be shown from has no look to open, only its download', () => {
    render(<FilesCard data={{ files: [{ name: 'model.bin', mimeType: 'application/octet-stream', bytes: 2, dataUri: 'data:application/octet-stream;base64,AAE=' }] }} />);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByText('BIN file · 2 B')).toBeTruthy();
  });
});

describe('the glance', () => {
  it('names the files closed, opens the one that is pressed, and says how many more there are', () => {
    compactly({ files: [1, 2, 3, 4, 5].map((n) => textFile(`part-${n}.txt`, `words of part ${n}`)) });
    expect(screen.queryByText('words of part 1')).toBeNull();
    expect(screen.queryByText('part-5.txt')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^part-2\.txt/ }));
    expect(screen.getByText('words of part 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more files' }));
    expect(screen.getByText('part-5.txt')).toBeTruthy();
  });
});

describe('what went wrong, in plain words', () => {
  it('a script that stopped early, and a file too large to keep', () => {
    render(<FilesCard data={madeFilesTroubleDemo} />);
    expect(screen.getByText('The script stopped before its end, so this file may not be complete.')).toBeTruthy();
    expect(screen.getByText(/every-visit\.csv \(24\.2 MB\) is too large to keep in a chat\. Ask for a smaller version/)).toBeTruthy();
  });

  it('too many files, and nothing that can be given', () => {
    expect(leftWords([{ name: 'a.png', bytes: 10, reason: 'many' }])).toBe('Not shown, because there were too many files: a.png (10 B). Ask for them in a zip.');
    const { container } = render(<FilesCard data={{ files: [{ name: 'gone.csv', bytes: 4 } as MadeFile] }} />);
    expect(container.textContent).toBe('There is no file to download here. Ask for it again.');
    expect(readFiles(undefined)).toEqual([]);
  });
});

describe('in the chat', () => {
  const inChat = (node: React.ReactNode, open = vi.fn()) => ({ open, ...render(<ChatPanelContext.Provider value={open}>{node}</ChatPanelContext.Provider>) });

  it('hands a file to the next message', () => {
    const got: unknown[] = [];
    const take = (e: Event) => got.push((e as CustomEvent).detail);
    window.addEventListener('dreamstream:attach', take);
    inChat(<FilesCard data={{ files: [textFile('out/notes.txt', 'hello')] }} />);
    fireEvent.click(screen.getByRole('button', { name: /Use in my next message/ }));
    window.removeEventListener('dreamstream:attach', take);
    expect(got).toEqual([{ name: 'notes.txt', mimeType: 'text/plain', dataUrl: `data:text/plain;base64,${encode('hello')}` }]);
  });

  it('opens any file in the reader, and saves it where there is no reader', async () => {
    const pdf: MadeFile = { name: 'plan.pdf', mimeType: 'application/pdf', bytes: 5, dataUri: 'data:application/pdf;base64,JVBERi0=', look: { kind: 'page', blocks: [{ as: 'text', text: 'Open at eight.' }], words: 3, pages: 2 } };
    const asked: OpenRequest[] = [];
    let there = true;
    const reader = (e: Event) => {
      if (!there) return;
      e.preventDefault();
      asked.push((e as CustomEvent<FileOpening>).detail.request);
    };
    window.addEventListener(OPENING_FILE_EVENT, reader);
    inChat(<TurnPlaceContext.Provider value={{ chatId: 'c1', turnId: 't1' }}><FilesCard data={{ files: [pdf, textFile('out/notes.txt', 'hello')] }} /></TurnPlaceContext.Provider>);
    expect(screen.getByText('PDF · 2 pages · 5 B')).toBeTruthy();
    expect(screen.getByText('How it opens, without the layout. The file has 2 pages.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open plan.pdf' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open out/notes.txt' }));
    expect(asked.map(({ blob, ...rest }) => ({ ...rest, size: blob?.size }))).toEqual([
      { name: 'plan.pdf', source: { from: 'made', chatId: 'c1', turnId: 't1', name: 'plan.pdf' }, mime: 'application/pdf', chatId: 'c1', size: 5 },
      { name: 'notes.txt', source: { from: 'made', chatId: 'c1', turnId: 't1', name: 'out/notes.txt' }, mime: 'text/plain', chatId: 'c1', size: 5 }
    ]);
    there = false;
    fireEvent.click(screen.getByRole('button', { name: 'Open out/notes.txt' }));
    await waitFor(() => expect(saved.map((s) => s.name)).toEqual(['notes.txt']));
    window.removeEventListener(OPENING_FILE_EVENT, reader);
  });

  it('copies the text of a text file, and says so', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    inChat(<FilesCard data={{ files: [textFile('notes.txt', 'Grüße')] }} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy the text' })));
    expect(writeText).toHaveBeenCalledWith('Grüße');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Copied' })).toBeTruthy());
  });

  it('is drawn for the artifact, and is not offered for a board: its bytes would not fit there', () => {
    inChat(<ChatArtifacts artifacts={[{ type: 'files', data: madeFilesDemo }]} />);
    const card = screen.getByText('Café opening pack').closest('[data-surface]') as HTMLElement;
    expect(within(card).getByRole('button', { name: 'Download all' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /dashboard/i })).toBeNull();
  });
});

describe('the small rules', () => {
  it('knows a figure from words', () => {
    expect(['12', '1,200.50', '-3', '45%', '$9', '1e-3', '(200)'].map(isFigure)).not.toContain(false);
    expect(['2026-03-02', 'A12', '3 cups', '10:30'].map(isFigure)).not.toContain(true);
  });

  it('puts the rows of a page back into one table and its points into one list', () => {
    expect(pageParts([{ as: 'item', text: 'a' }, { as: 'item', text: 'b' }, { as: 'row', text: '1 | 2' }, { as: 'row', text: '3 | 4' }, { as: 'text', text: 'end' }])).toEqual([
      { as: 'list', items: ['a', 'b'] }, { as: 'table', rows: [['1', '2'], ['3', '4']] }, { as: 'text', text: 'end' }
    ]);
  });

  it('says how much is in a file', () => {
    expect(madeFilesDemo.files.map((f) => factsOf(f).join(', '))).toEqual([
      'Excel workbook, 2 sheets, 3 KB', 'Word document, 102 words, 2 KB', 'Slides, 4 slides, 7 KB', 'CSV table, 28 rows, 474 B', 'Drawing (SVG), 1 KB'
    ]);
    expect(zipName('  ')).toBe('files.zip');
  });
});
