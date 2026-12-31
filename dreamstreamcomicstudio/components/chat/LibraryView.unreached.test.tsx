// @vitest-environment jsdom
// The Library on a new device while the account does not answer: nobody knows that nothing is kept, so it is not said.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../services/chatStorage';
import { setLibraryOwner } from '../../services/library/owner';
import { deviceStore } from '../../services/library/deviceStore';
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
