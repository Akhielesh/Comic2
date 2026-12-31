// @vitest-environment jsdom
// The library's windows: adding something, reading something, and taking a copy of the list.
import { Blob as NodeBlob } from 'node:buffer';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc } from '../../../shared/library/types';
import { deviceStore } from '../../../services/library/deviceStore';
import { GUEST } from '../../../services/library/owner';
import { library } from '../../../services/library/store';
import { registerTextExtractor } from '../../../services/library/text';
import { AddDialog } from './AddDialog';
import { ItemCover } from './ItemCover';
import { ItemViewer } from './ItemViewer';
import { StorageDialog } from './StorageDialog';

vi.stubGlobal('Blob', NodeBlob);
let made: Blob[] = [];
URL.createObjectURL = (b) => (made.push(b as Blob), `blob:${made.length}`);
URL.revokeObjectURL = () => undefined;
const noop = () => undefined;

const keep = async (over: Partial<LibraryDoc>, words: string) => {
  const doc: LibraryDoc = { id: 'x', shelf: 'document', title: 'Saved page', kept: 'device', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 1, updatedAt: 1, ...over };
  await deviceStore.putDoc(GUEST, doc);
  await deviceStore.putFile(GUEST, doc.id, { blob: new Blob([words]), compression: 'none' }, true);
  await library.refresh();
};
beforeEach(async () => {
  made = [];
  for (const d of await deviceStore.docs(GUEST)) await deviceStore.dropDoc(GUEST, d.id);
  await library.refresh();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('adding from an address', () => {
  it('says whose files are kept, and what happens with the rest', () => {
    render(<AddDialog state={{ ...library.state(), where: 'account' }} onClose={noop} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('Files from Project Gutenberg, Standard Ebooks, OpenStax, arXiv and OAPEN are kept. For other sites the link is saved.');
  });
  it('takes an address with a stray percent sign in it', async () => {
    render(<AddDialog state={library.state()} onClose={noop} />);
    fireEvent.change(screen.getByPlaceholderText('https://'), { target: { value: 'https://shop.example.org/sale/save-50%.pdf' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The link to "save 50%" is saved.')).toBeInTheDocument();
  });
});

describe('a cover set in type', () => {
  it('says what it is under its author, in a line that may run on: on the narrow covers nothing is cut at the edge', () => {
    const doc = { id: 'x', shelf: 'document', kind: 'docx', title: 'Mooring agreement', author: 'The boat club', kept: 'device', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 1, updatedAt: 1 } satisfies LibraryDoc;
    render(<ItemCover doc={doc} />);
    const kind = screen.getByText('Word document');
    expect(kind.previousElementSibling).toHaveTextContent('The boat club');
    for (let el: Element | null = kind; el; el = el.parentElement) expect(el.className).not.toMatch(/shrink-0|whitespace-nowrap|truncate|items-end/);
  });
});

describe('reading', () => {
  it('a kept web page shows its words, and its download is plain bytes: it never opens as a page of this app', async () => {
    await keep({ kind: 'html' }, '<html><body><p>The words of the page.</p><script>steal()</script></body></html>');
    render(<ItemViewer id="x" onClose={noop} />);
    expect(await screen.findByText('The words of the page.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download' })).toHaveAttribute('href', 'blob:1');
    expect(made.map((b) => b.type)).toEqual(['application/octet-stream']);
  });
  it('a file whose words cannot be read says so and still offers the download', async () => {
    const undo = registerTextExtractor(['rtf'], async () => async () => Promise.reject(new Error('broken')));
    await keep({ kind: 'rtf' }, '{\\rtf1');
    render(<ItemViewer id="x" onClose={noop} />);
    expect(await screen.findByText('The words in this file could not be read here. Download it to read it in another app.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download' })).toBeInTheDocument();
    undo();
  });
});

describe('a copy of the list', () => {
  it('says so when it could not be made', async () => {
    await keep({ kind: 'txt' }, 'words');
    vi.spyOn(library, 'exportList').mockRejectedValue(new Error('no'));
    render(<StorageDialog state={library.state()} doings={{ remove: noop, keepLink: noop }} busy={false} note="" onClose={noop} />);
    fireEvent.click(screen.getByRole('button', { name: 'Download my list and highlights' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your list could not be put together. Close this window and try again.'));
  });
});
