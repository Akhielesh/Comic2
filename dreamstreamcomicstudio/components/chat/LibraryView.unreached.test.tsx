// @vitest-environment jsdom
// The Library on a new device while the account does not answer: nobody knows that nothing is kept, so it is not said.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import type { LibraryDoc } from '../../shared/library/types';
import { forgetLibraryOf, setLibraryOwner } from '../../services/library/owner';
import { deviceStore } from '../../services/library/deviceStore';
import { libraryApi } from '../../services/library/api';
import { library } from '../../services/library/store';
import { LibraryView } from './LibraryView';

const sessions = [{ id: 's1', title: 'Lisbon', updatedAt: 1, turns: [{ id: 't1', role: 'user', content: '', createdAt: 1, attachments: [{ id: 'a1', name: 'Hotel.pdf', mimeType: 'application/pdf', kind: 'document', dataUrl: 'data:application/pdf;base64,JVBERg==' }] }] }] as unknown as ChatSession[];
const show = (tab: 'all' | 'book', chats: ChatSession[]) =>
  act(async () => void render(<LibraryView sessions={chats} comics={[]} initialTab={tab} onOpenSource={() => undefined} onUseInChat={() => undefined} onUseReference={() => undefined} />));

afterEach(() => {
  cleanup();
  setLibraryOwner(null);
  vi.unstubAllGlobals();
});

const ADA = '0a1b2c3d-0000-4000-8000-000000000001';
const CAL = '0a1b2c3d-0000-4000-8000-000000000003';
const DEE = '0a1b2c3d-0000-4000-8000-000000000004';
const BEN = '0a1b2c3d-0000-4000-8000-000000000002';

describe('the Library while the account does not answer', () => {
  it('says so on the shelf and on the wall, gives no numbers for what it does not know, and tries again when asked', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    setLibraryOwner(ADA);
    await act(async () => void (await library.refresh().catch(() => undefined)));
    expect(library.state().behind).toBe(true);

    await show('book', sessions);
    expect(screen.getByRole('heading', { name: 'Your account could not be reached' })).toBeInTheDocument();
    expect(screen.queryByText('No books yet')).toBeNull();
    expect(screen.getByRole('radio', { name: /^Books/ })).toHaveAccessibleName('Books');
    expect(screen.getByRole('radio', { name: /^Files/ })).toHaveAccessibleName('Files, 1 items');
    const again = vi.spyOn(library, 'refresh').mockResolvedValue(undefined as never);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledTimes(1);
    again.mockRestore();

    fireEvent.click(screen.getByRole('radio', { name: /^All/ }));
    expect(screen.getByText(/^Your account could not be reached\. This is what this device last had/)).toBeInTheDocument();
    expect(screen.getByText('Hotel.pdf')).toBeInTheDocument();
    cleanup();
    await show('all', []);
    expect(screen.getByRole('heading', { name: 'Your account could not be reached' })).toBeInTheDocument();
  });
  it('that answered once and held nothing says it is empty, and that this may be old', async () => {
    const list = vi.spyOn(libraryApi, 'list').mockResolvedValueOnce({ items: [], usage: { usedBytes: 0, heldBytes: 0, limitBytes: 5e8, maxFileBytes: 5e7, count: 0 } }).mockRejectedValue(new Error('no connection'));
    setLibraryOwner(CAL);
    await act(async () => void (await library.refresh()));
    await act(async () => void (await library.refresh()));
    expect(library.state()).toMatchObject({ behind: true, docs: [], readAt: expect.any(Number) });
    for (const [tab, title] of [['book', 'No books yet'], ['all', 'Nothing here yet']] as const) {
      await show(tab, []);
      expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.getByText(/^Your account could not be reached\. It was empty when it last answered\./)).toBeInTheDocument();
      expect(screen.queryByText(/The books and documents you keep in it/)).toBeNull();
      cleanup();
    }
    list.mockRestore();
  });
  it('still knows after a reload that the account held nothing, and forgets it when the account leaves this device', async () => {
    const usage = (count: number) => ({ usedBytes: 0, heldBytes: 0, limitBytes: 5e8, maxFileBytes: 5e7, count });
    const list = vi.spyOn(libraryApi, 'list').mockResolvedValueOnce({ items: [], usage: usage(0) }).mockRejectedValue(new Error('no connection'));
    /** The page is loaded again: of the shelf only what the device keeps is left. */
    const reload = async () => {
      setLibraryOwner(null);
      setLibraryOwner(DEE);
      await act(async () => void (await library.refresh()));
      expect(library.state()).toMatchObject({ behind: true, docs: [], readAt: null });
      await show('book', []);
    };
    const saysEmpty = () => Boolean(screen.queryByText(/^Your account could not be reached\. It was empty when it last answered\./));
    setLibraryOwner(DEE);
    await act(async () => void (await library.refresh()));
    await reload();
    expect(saysEmpty()).toBe(true);
    expect(screen.getByRole('heading', { name: 'No books yet' })).toBeInTheDocument();
    // How much room is used was not kept, so it is not said.
    expect(screen.queryByRole('button', { name: /^Storage/ })).toBeNull();
    cleanup();

    // It holds something by now, but this device could not keep it: that is not empty.
    const book: LibraryDoc = { id: 'tide', shelf: 'book', title: 'The Quiet Tide', kept: 'link', compression: 'none', addedBy: 'address', highlights: [], tags: [], createdAt: 1, updatedAt: 1 };
    list.mockResolvedValueOnce({ items: [book], usage: usage(1) });
    await act(async () => void (await library.refresh()));
    await deviceStore.dropDoc(DEE, 'tide');
    await reload();
    expect(saysEmpty()).toBe(false);
    cleanup();

    // The last one is taken out, and the account says that this leaves nothing.
    list.mockResolvedValueOnce({ items: [book], usage: usage(1) });
    await act(async () => void (await library.refresh()));
    const remove = vi.spyOn(libraryApi, 'remove').mockResolvedValue({ usage: usage(0) } as never);
    await act(async () => void (await library.remove('tide')));
    await reload();
    expect(saysEmpty()).toBe(true);
    cleanup();

    await forgetLibraryOf(DEE);
    expect(Object.keys(localStorage).filter((key) => key.includes(DEE))).toEqual([]);
    await reload();
    expect(saysEmpty()).toBe(false);
    remove.mockRestore();
    list.mockRestore();
  });
  it('shows what the device last had, and no number for the room it takes, which only the account knows', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    await deviceStore.putDoc(BEN, { id: 'tide', shelf: 'book', kind: 'epub', title: 'The Quiet Tide', kept: 'account', compression: 'none', addedBy: 'upload', storedBytes: 900_000, highlights: [], tags: [], createdAt: 1, updatedAt: 1 });
    setLibraryOwner(BEN);
    await act(async () => void (await library.refresh().catch(() => undefined)));
    await show('book', []);
    expect(screen.getByRole('button', { name: /^The Quiet Tide/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText(/^0 KB of/)).toBeNull();
  });
});
