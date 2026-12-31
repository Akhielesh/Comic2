// The files a script made: each one downloads with its own name and bytes, all of them as one zip, a web page is shown
// as the page it is, and a file the chat could not keep is named with the reason instead of a button.
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';

const saved = vi.hoisted(() => ({ triggerDownload: vi.fn<(name: string, blob: Blob) => void>() }));
vi.mock('../../../services/chatUtils', async (original) => ({ ...(await original<Record<string, unknown>>()), triggerDownload: saved.triggerDownload }));

import type { MadeFile, MadeFilesArtifact } from '../../../apiTypes';
import { ChatArtifacts } from './ChatArtifacts';
import { DensityProvider } from './kit';
import { MadeFilesCard } from './MadeFilesCard';
import { pageOf } from './madeFiles.model';

const file = (name: string, mimeType: string, content: string | Uint8Array): MadeFile => {
  const bytes = Buffer.from(content);
  return { name, mimeType, size: bytes.length, dataUrl: `data:${mimeType};base64,${bytes.toString('base64')}` };
};
const CSV = file('report.csv', 'text/csv', 'città,rain\nLisbon,3\n');
const PDF = file('data/paper.pdf', 'application/pdf', new Uint8Array([37, 80, 68, 70, 0, 255, 128]));
const PAGE = file('index.html', 'text/html', '<!doctype html><html><head><title>Rain</title></head><body>Hello</body></html>');
const TOO_BIG: MadeFile = { name: 'big.csv', mimeType: 'text/csv', size: 9_000_000, note: 'Too big to keep in the chat: the most is 4 MB a file.' };

const show = (files: MadeFile[], extra: Partial<MadeFilesArtifact> = {}, density: 'detailed' | 'compact' = 'detailed') =>
  render(
    <DensityProvider value={density}>
      <MadeFilesCard data={{ files, ...extra }} />
    </DensityProvider>
  );
/** jsdom's Blob has no arrayBuffer(). */
const bytesOf = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
const button = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  saved.triggerDownload.mockReset();
  // The page card draws a page once it is on screen and has a width; jsdom gives it neither.
  vi.stubGlobal('IntersectionObserver', undefined);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(640);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('MadeFilesCard', () => {
  it('downloads a file with its own name, type and bytes', async () => {
    show([CSV]);
    expect(screen.getByText(/^CSV · /)).toBeTruthy();
    fireEvent.click(button('Download report.csv'));
    const [name, blob] = saved.triggerDownload.mock.calls[0];
    expect(name).toBe('report.csv');
    expect(blob.type).toBe('text/csv');
    expect(new TextDecoder().decode(await bytesOf(blob))).toBe('città,rain\nLisbon,3\n');
    // One file has nothing to gather into a zip.
    expect(screen.queryByRole('button', { name: 'Download all' })).toBeNull();
  });

  it('puts several files in one zip, folders and binary bytes kept, and leaves out the one that is not here', async () => {
    show([CSV, PDF, TOO_BIG]);
    fireEvent.click(button('Download paper.pdf'));
    expect(saved.triggerDownload.mock.calls[0][0]).toBe('paper.pdf');

    fireEvent.click(button('Download all'));
    await waitFor(() => expect(saved.triggerDownload).toHaveBeenCalledTimes(2));
    const [name, blob] = saved.triggerDownload.mock.calls[1];
    expect(name).toBe('dreamstream-files.zip');
    const zip = await JSZip.loadAsync(await bytesOf(blob));
    expect(Object.values(zip.files).filter((f) => !f.dir).map((f) => f.name).sort()).toEqual(['data/paper.pdf', 'report.csv']);
    expect([...(await zip.file('data/paper.pdf')!.async('uint8array'))]).toEqual([37, 80, 68, 70, 0, 255, 128]);
  });

  it('names a file that was too big, says why, and offers no download for it', () => {
    show([CSV, TOO_BIG], { more: 3 });
    const line = screen.getByTitle('big.csv').closest('li')!;
    expect(within(line).getByText('Too big to keep in the chat: the most is 4 MB a file.')).toBeTruthy();
    expect(within(line).queryByRole('button')).toBeNull();
    expect(screen.getByText('3 more files were left out.')).toBeTruthy();
  });

  it('says so when a file cannot be read, and saves nothing', () => {
    show([{ ...CSV, dataUrl: 'data:text/csv;base64,%%%' }]);
    fireEvent.click(button('Download report.csv'));
    expect(screen.getByRole('alert').textContent).toMatch(/could not be read/);
    expect(saved.triggerDownload).not.toHaveBeenCalled();
  });

  it('never offers a file by its address', () => {
    show([{ ...CSV, dataUrl: 'https://example.com/report.csv' }]);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('This file was not kept.')).toBeTruthy();
  });

  it('shows the start of a table on request', () => {
    show([CSV]);
    const look = button('Look inside report.csv');
    expect(look.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(look);
    expect(screen.getByRole('group', { name: 'The start of report.csv' }).textContent).toContain('Lisbon,3');
    fireEvent.click(button('Hide report.csv'));
    expect(screen.queryByRole('group', { name: 'The start of report.csv' })).toBeNull();
  });

  it('shows a web page as the page it is, and lets it be put away', () => {
    const { container } = show([CSV, PAGE]);
    const frame = () => container.querySelector('iframe');
    expect(frame()?.getAttribute('srcdoc')).toContain('Hello');
    // A page a script wrote is as closed off as any other page in the chat.
    expect(frame()?.getAttribute('sandbox')).not.toContain('allow-same-origin');
    expect(button('Download index.html')).toBeTruthy();
    fireEvent.click(button('Hide index.html'));
    expect(frame()).toBeNull();
  });

  it('shows only the page card for a page on its own, and lines only when compact', () => {
    const alone = show([PAGE]);
    expect(alone.container.querySelector('iframe')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Download index.html' })).toBeNull(); // the page card has its own
    alone.unmount();

    const { container } = show([PAGE, CSV], {}, 'compact');
    expect(container.querySelector('iframe')).toBeNull();
    expect(screen.queryByRole('button', { name: /^(?:Look inside|Hide)/ })).toBeNull();
    expect(button('Download index.html')).toBeTruthy();
  });

  it('makes a whole page of a file that is a piece of one', () => {
    expect(pageOf(file('a.html', 'text/html', '<table><tr><td>1</td></tr></table>'))).toMatch(/^<!doctype html>[\s\S]*<table>[\s\S]*<\/html>$/);
    expect(pageOf(file('b.html', 'text/html', '<!doctype html><html><body>x'))).toMatch(/<\/html>$/);
  });

  it('draws nothing broken from a payload that is not what it should be', () => {
    show([null, { name: 3 }, {}] as unknown as MadeFile[]);
    expect(screen.getByText('There are no files here.')).toBeTruthy();
  });

  it('cannot be pinned to a board from the chat: the bytes stay in the chat', async () => {
    await act(async () => {
      render(<ChatArtifacts artifacts={[{ type: 'made_files', data: { title: 'report.csv', files: [CSV] }, origin: { tool: 'run_python', args: { code: 'x' } } }]} />);
    });
    expect(button('Download report.csv')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /pin|board/i })).toBeNull();
  });
});
