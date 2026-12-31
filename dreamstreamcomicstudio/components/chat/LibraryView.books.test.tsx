// @vitest-environment jsdom
// Books and documents in the Library: what the shelf shows, what can be done with an item, and that signed out none of
// it asks the server for anything.
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryDoc } from '../../shared/library/types';

import { deviceStore } from '../../services/library/deviceStore';
import { OPEN_ITEM_EVENT, type OpenItemRequest } from '../../services/library/openItem';
import { GUEST, setLibraryOwner } from '../../services/library/owner';
import { library } from '../../services/library/store';
import { LibraryView } from './LibraryView';

// jsdom has no IndexedDB (deviceStore keeps the shelf in memory then), and a Blob that cannot be read: Node's can.
vi.stubGlobal('Blob', NodeBlob);
vi.stubGlobal('File', NodeFile);
URL.createObjectURL = () => 'blob:here';
URL.revokeObjectURL = () => undefined;

const TEXT = '# Opening\n\nThe coast in winter.\n\n# The moon\n\nThe moon pulls the water towards it.';
const doc = (over: Partial<LibraryDoc>): LibraryDoc => ({ id: 'tide', shelf: 'book', kind: 'md', title: 'The Quiet Tide', author: 'M. Quill', kept: 'device', compression: 'none', addedBy: 'upload', highlights: [], tags: [], createdAt: 3, updatedAt: 3, ...over });
const DOCS = [
  doc({
    originalBytes: 1_500_000, storedBytes: 500_000, compression: 'gzip', place: { at: 'c:0', percent: 42, label: 'The moon', when: 1 }, openedAt: 9, chatId: 's1',
    fileUrl: 'https://books.example.org/tide.md', pageUrl: 'https://books.example.org/tide', licence: { basis: 'open-licence', words: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', source: 'Example Press' },
    highlights: [{ id: 'h1', at: 'c:40', text: 'The moon pulls the water towards it.', hue: 4, label: 'The moon', note: 'why both sides', asked: [{ chatId: 's2', turnId: 't', when: 1 }], createdAt: 1, updatedAt: 1 }]
  }),
  doc({ id: 'device-atlas', title: 'Pocket Atlas', author: 'Various', kept: 'link', kind: 'pdf', pageUrl: 'https://maps.example.org/a', fileUrl: 'https://maps.example.org/a.pdf', createdAt: 2 }),
  doc({ id: 'notes', shelf: 'document', title: 'Lecture notes', author: undefined, storedBytes: 900, createdAt: 1 })
];

const setup = async (props: Partial<React.ComponentProps<typeof LibraryView>> = {}) => {
  const on = { onOpenSource: vi.fn(), onUseInChat: vi.fn(), onUseReference: vi.fn() };
  await act(async () => {
    render(<LibraryView sessions={[]} comics={[]} initialTab="book" {...on} {...props} />);
  });
  await screen.findByRole('radio', { name: /^Books/ });
  return on;
};
const more = async (title: string, item: RegExp) => {
  const trigger = screen.getByRole('button', { name: `More for ${title}` });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: 'mouse' });
  fireEvent.click(await screen.findByRole('menuitem', { name: item }));
};

beforeEach(async () => {
  window.localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('signed out, the Library asks the server for nothing'))));
  for (const d of await deviceStore.docs(GUEST)) await deviceStore.dropDoc(GUEST, d.id);
  for (const d of DOCS) await deviceStore.putDoc(GUEST, d);
  await deviceStore.putFile(GUEST, 'tide', { blob: new Blob([TEXT]), compression: 'none' }, true);
  await library.refresh();
});
afterEach(() => {
  expect(fetch).not.toHaveBeenCalled();
  cleanup();
});

describe('Books and documents in the Library', () => {
  it('keeps them on their own tabs, with the reading, the size and what is only a link', async () => {
    await setup();
    const books = screen.getByRole('list', { name: 'Books' });
    expect(within(books).getAllByRole('listitem')).toHaveLength(2);
    expect(within(books).getByText('42% read')).toBeInTheDocument();
    expect(within(books).getByRole('progressbar', { name: 'Read so far in The Quiet Tide' })).toHaveAttribute('aria-valuenow', '42');
    expect(within(books).getByText('Link · maps.example.org')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /^Documents/ }));
    expect(screen.getByRole('list', { name: 'Documents' })).toHaveTextContent('Lecture notes');
  });

  it('a search finds a book by a passage marked in it, and shows the passage', async () => {
    await setup();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pulls water' } });
    const books = await screen.findByRole('list', { name: 'Books' });
    await waitFor(() => expect(within(books).getAllByRole('listitem')).toHaveLength(1));
    expect(within(books).getByText('The moon pulls the water towards it.')).toBeInTheDocument();
  });

  it('details say where it came from, both sizes, the licence and the highlights, and lead back to the chats', async () => {
    const { onOpenSource } = await setup();
    await more('The Quiet Tide', /Details/);
    const dialog = await screen.findByRole('dialog', { name: 'The Quiet Tide' });
    expect(dialog).toHaveTextContent(/1\.4 MB, stored as 488 KB, on this device only/);
    expect(within(dialog).getByRole('link', { name: /CC BY 4\.0/ })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
    expect(dialog).toHaveTextContent('why both sides');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open the chat about it' }));
    expect(onOpenSource).toHaveBeenCalledWith('s2');
  });

  it('puts a book into a chat as a reference, never as the whole file', async () => {
    const { onUseReference } = await setup();
    await more('The Quiet Tide', /Use in a new chat/);
    await waitFor(() => expect(onUseReference).toHaveBeenCalledTimes(1));
    expect(onUseReference.mock.calls[0][0]).toMatchObject({ kind: 'text', name: 'The Quiet Tide', library: { itemId: 'tide', part: 'whole' } });
  });

  it('opens a book in the full reader when there is one, and reads its words itself when there is not', { timeout: 30_000 }, async () => {
    await setup();
    const reader = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener(OPEN_ITEM_EVENT, reader);
    fireEvent.click(screen.getByRole('button', { name: /^The Quiet Tide, by/ }));
    expect((reader.mock.calls[0][0] as CustomEvent<OpenItemRequest>).detail).toMatchObject({ id: 'tide' });
    expect(screen.queryByRole('dialog')).toBeNull();
    window.removeEventListener(OPEN_ITEM_EVENT, reader);

    fireEvent.click(screen.getByRole('button', { name: /^The Quiet Tide, by/ }));
    // The viewer comes in a file of its own.
    const dialog = await screen.findByRole('dialog', { name: 'The Quiet Tide' }, { timeout: 20_000 });
    expect(await within(dialog).findByText('The moon pulls the water towards it.')).toBeInTheDocument();
  });

  it('says what takes the room, and removes only after being asked twice', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: /^Storage: / }));
    const dialog = await screen.findByRole('dialog', { name: 'Library storage' });
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual([expect.stringContaining('The Quiet Tide'), expect.stringContaining('Lecture notes')]);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Lecture notes' }));
    const sure = await screen.findByRole('alertdialog');
    expect(library.get('notes')).toBeDefined();
    fireEvent.click(within(sure).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(library.get('notes')).toBeUndefined());
  });

  it('adds a file from this device, and an address as a link while signed out', async () => {
    await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Add book' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add to your library' });
    await act(async () => {
      fireEvent.change(within(dialog).getByLabelText('Choose files to keep'), { target: { files: [new File(['Low tide at six.'], 'harbour log.txt', { type: 'text/plain' })] } });
    });
    await waitFor(() => expect(dialog).toHaveTextContent('"harbour log" is in your library.'));
    expect(library.state().docs.find((d) => d.title === 'harbour log')).toMatchObject({ kept: 'device', shelf: 'book', kind: 'txt' });

    const address = within(dialog).getByRole('textbox', { name: 'Or from an address' });
    fireEvent.change(address, { target: { value: 'ftp://x' } });
    fireEvent.submit(address.closest('form')!);
    expect(dialog).toHaveTextContent('Give an address that starts with https.');
    fireEvent.change(address, { target: { value: 'https://books.example.org/files/night-owls.pdf' } });
    fireEvent.submit(address.closest('form')!);
    await waitFor(() => expect(library.state().docs.find((d) => d.title === 'night owls')).toMatchObject({ kept: 'link' }));
  });

  it('an empty shelf says what belongs there', async () => {
    for (const d of DOCS) await library.remove(d.id);
    await setup();
    expect(screen.getByRole('heading', { name: 'No books yet' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add book' })).toBeInTheDocument();
  });
});

describe('files dropped on the page', () => {
  const page = () => document.querySelector<HTMLElement>('[data-chat-drop]')!;
  const carry = (files: File[], items: unknown[] = []) => ({ dataTransfer: { types: ['Files'], files, items, dropEffect: '' } });
  const text = (name: string, words: string) => new File([words], name, { type: 'text/plain' });

  it('says what will happen while they are held, then keeps them and says so', async () => {
    await setup({ initialTab: 'all' });
    const field = carry([text('Field guide.txt', 'Birds of the northern coast.')]);
    fireEvent.dragEnter(page(), field);
    expect(document.querySelector('[data-drop-sign]')).toHaveTextContent('Drop to add to your library');
    expect(document.querySelector('[data-drop-sign]')).toHaveTextContent('up to 50 MB each. They are kept on this device only.');
    await act(async () => void fireEvent.drop(page(), field));
    expect(document.querySelector('[data-drop-sign]')).toBeNull();
    expect(await screen.findByText('"Field guide" is in your library.')).toHaveAttribute('role', 'status');
    expect((await deviceStore.docs(GUEST)).find((d) => d.title === 'Field guide')).toMatchObject({ kept: 'device', shelf: 'document', addedBy: 'upload' });
  });

  it('puts them on the tab that is open, and says it for each one that cannot be kept', async () => {
    await setup();
    const files = [text('Sea charts.txt', 'Charts of the sea.'), new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], 'shell.png', { type: 'image/png' })];
    await act(async () => void fireEvent.drop(page(), carry(files)));
    const said = await screen.findByText(/"Sea charts" is in your library\./);
    expect(said).toHaveTextContent('shell.png: This kind of file cannot be kept in the library.');
    expect(screen.getByRole('list', { name: 'Books' })).toHaveTextContent('Sea charts');
  });

  it('what still waits when somebody else signs in is not put in their library, nor left on the device for the next one', async () => {
    const ADA = '11111111-1111-4111-8111-111111111111';
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)));
    setLibraryOwner(ADA);
    const add = vi.spyOn(library, 'addFile').mockImplementation(async () => {
      setLibraryOwner(null);
      throw new Error('The active account changed.');
    });
    try {
      await setup();
      await act(async () => {
        fireEvent.drop(page(), carry([text('Will.txt', 'My will.'), text('Letters.txt', 'My letters.')]));
        fireEvent.drop(page(), carry([text('Diary.txt', 'My diary.')]));
      });
      expect(library.state().owner).toBe(GUEST);
      expect(add).toHaveBeenCalledTimes(1);
    } finally {
      add.mockRestore();
      setLibraryOwner(null);
      vi.stubGlobal('fetch', vi.fn());
    }
  });

  it('a folder is not taken, and the person is told what to do', async () => {
    await setup();
    const folder = { kind: 'file', webkitGetAsEntry: () => ({ isDirectory: true }), getAsFile: () => null };
    await act(async () => void fireEvent.drop(page(), carry([new File([], 'Papers')], [folder])));
    expect(await screen.findByText('A folder cannot be added. Open it and drop the files inside.')).toBeInTheDocument();
    expect(await deviceStore.docs(GUEST)).toHaveLength(DOCS.length);
  });
});
